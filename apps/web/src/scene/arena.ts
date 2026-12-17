import * as T from 'three'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { W, H, world, type Point } from '@qed/engine'
import { Field, HEAD, height } from './field'
import { Obelisk } from './obelisk'
import { Shots, type Spark } from './shots'
import type { Attack, Certificate, CommissionViewState } from '../source'

export interface Frame {
  previewTime: number
  tick: number
  player: Point
  proof?: Certificate
  alert: boolean
  focus: boolean
  follow: boolean
  showRiver: boolean
  sparks: Spark[]
  witness: boolean
  recorded?: { position: Point; tick: number; hit: boolean; focus?: boolean }
  hit?: { tick: number; point: Point; progress: number }
  split: number
  reduced: boolean
  commission?: CommissionViewState
}
const composite = new T.ShaderMaterial({
  depthTest: false,
  depthWrite: false,
  uniforms: {
    plate: { value: null },
    player: { value: new T.Vector2() },
    alert: { value: 0 },
    halo: { value: 9 },
    impact: { value: 0 },
    reduced: { value: 0 },
    witness: { value: 0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}
  `,
  fragmentShader: `
    uniform sampler2D plate;
    uniform vec2 player;
    uniform float alert,halo,impact,reduced,witness;
    varying vec2 vUv;
    float circle(float d,float r,float aa){return 1.-smoothstep(r-aa,r+aa,d);}
    void main(){
      vec2 p=vec2(vUv.x*384.,448.-vUv.y*512.);
      vec2 dir=p-player;
      float t=impact*(1.-reduced);
      float l=length(dir);
      float angle=atan(dir.y,dir.x);
      float sector=floor(angle*6.);
      float facet=fract(sin(sector*68.12)*333.4);
      float wave=l-(140.+facet*16.)*t;
      float fracture=abs(fract(angle*6.+.006*l*(facet-.5))-.5);
      float cracks=(1.-smoothstep(.0,.023,fracture))*smoothstep(-84.,-6.,wave)*(1.-smoothstep(-6.,8.,wave))*sin(t*3.14159);
      float ring=exp(-abs(wave)*.27)*sin(t*3.14159);
      vec2 q=player+dir/(1.+.12*t)+dir/max(l,1.)*ring*(6.+facet*7.);
      vec2 uv=vec2(q.x/384.,(448.-q.y)/512.);
      vec2 shift=ring*dir/max(1.,l)*.006;
      vec3 col=texture2D(plate,uv).rgb;
      if(t>0.){
        col.r=texture2D(plate,uv+shift).r;
        col.b=texture2D(plate,uv-shift).b;
        col+=cracks*vec3(.53,.39,.37);
      }
      col*=mix(vec3(.55,.61,.72),vec3(1.32,1.08,1.12),smoothstep(.015,.36,max(col.r,max(col.g,col.b))));
      if(p.y<0.)col*=smoothstep(-64.,-53.,p.y)*smoothstep(0.,96.,192.-abs(p.x-192.));
      col+=vec3(1.2,.45,.32)*ring+vec3(.042,.022,.02)*impact*reduced;
      gl_FragColor=vec4(col,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      // This pass is in display space. No post-processing touches the core.
      float d=l/(1.+.12*t),aa=max(.32,fwidth(d)*.54);
      vec3 ink=vec3(.019,.022,.043);
      vec3 light=mix(mix(vec3(1.,.986,.908),vec3(.29,1.,1.),witness),vec3(1.,.18,.17),alert);
      vec3 outColor=gl_FragColor.rgb;
      float h=abs(d-halo);
      outColor+=light*exp(-abs(d-5.)*.19)*.34;
      outColor=mix(outColor,ink,circle(h,1.35,aa)*.87);
      outColor=mix(outColor,light,circle(h,.62,aa));
      vec2 a=abs(dir);
      float marks=max(abs(max(a.x,a.y)-halo-2.7)*.42,min(a.x,a.y));
      outColor=mix(outColor,light,circle(marks,.75,aa));
      outColor=mix(outColor,ink,circle(d,4.5,aa));
      outColor=mix(outColor,light,circle(d,3.,aa));
      if(p.y<0.)outColor=mix(vec3(.024,.027,.043),outColor,smoothstep(-64.,-53.,p.y)*smoothstep(0.,94.,192.-abs(p.x-192.)));
      gl_FragColor.rgb=outColor;
    }`,
})

export class Arena {
  private scene = new T.Scene()
  private camera = new T.OrthographicCamera(0, W, HEAD, -H, 0.1, 260)
  private field = new Field()
  private emitter = new T.Vector2()
  private boss = new Obelisk()
  private shots = new Shots(this.scene)
  private renderer: T.WebGLRenderer
  private bloom?: UnrealBloomPass
  private target: T.WebGLRenderTarget
  private output = new FullScreenQuad(composite.clone())
  private cursors!: ReturnType<typeof world>[]
  private lines: string[] = []
  private active!: Uint16Array
  private pulse!: Float32Array
  private level = 0
  private slow = 0
  private width = 0
  private height = 0
  private scale = 1
  private density = 1
  private resized = true

  constructor(private canvas: HTMLCanvasElement) {
    const context = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      powerPreference: 'high-performance',
    })
    if (!context) throw Error('WebGL2 unavailable')
    this.renderer = new T.WebGLRenderer({ canvas, context, alpha: true })
    this.renderer.toneMapping = T.ReinhardToneMapping
    this.renderer.autoClear = false
    const hdr = !!context.getExtension('EXT_color_buffer_float')
    this.target = new T.WebGLRenderTarget(1, 1, {
      type: hdr ? T.HalfFloatType : T.UnsignedByteType,
      samples: Math.min(context.getParameter(context.MAX_SAMPLES), 4),
    })
    if (hdr) this.bloom = new UnrealBloomPass(new T.Vector2(1, 1), 0.65, 0.35, 1.1)
    // Limit low frequency haze at high bullet counts.
    this.bloom?.bloomTintColors.forEach((t, i) => t.setScalar([1, 0.58, 0.24, 0.09, 0.025][i]))
    this.camera.position.z = 100
    this.scene.add(this.field.mesh, this.boss.group)
    this.resize()
  }
  get quality() {
    return { level: this.level, dpr: this.density, hdr: !!this.bloom }
  }
  setAttack(attack: Attack, active: Uint16Array, pulse: Float32Array) {
    this.cursors = [world(attack.events), world(attack.events)]
    this.lines = attack.score.parts.map((p) => p.primitive + '(' + p.every + ')')
    this.active = active
    this.pulse = pulse
    const initial = attack.events[0]
    this.emitter.set(initial.x > 0 && initial.x < W ? initial.x : 192, initial.y > 12 ? initial.y : 136)
  }
  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas
    if (!w || !h) return
    this.density = Math.min(
      window.devicePixelRatio,
      Math.max(1, 2 - (this.level > 2 ? (this.level - 2) * 0.5 : 0)),
    )
    this.width = Math.round(w * this.density)
    this.height = Math.round(h * this.density)
    this.renderer.setSize(this.width, this.height, false)
    this.scale = Math.min(this.width / W, this.height / height)
    const style = this.canvas.parentElement!.style
    style.setProperty('--board', (this.scale * W) / this.density + 'px')
    style.setProperty('--duo', (this.splitScale() * W) / this.density + 'px')
    this.resized = true
  }
  private splitScale() {
    return Math.min(
      (this.width - 32 * this.density) / (W * 2),
      (this.height - 136 * this.density) / height,
    )
  }
  pointer(x: number, y: number): Point {
    const r = this.canvas.getBoundingClientRect()
    return [
      ((x - r.left - r.width / 2) * this.density) / this.scale + W / 2,
      ((y - r.top - r.height / 2) * this.density) / this.scale + height / 2 - HEAD,
    ]
  }
  adapt(dt: number) {
    this.slow = Math.max(0, this.slow + (dt > 20 ? 1 : -0.5))
    if (this.slow > 28 && this.level < 4) {
      this.level++
      this.resize()
      this.slow = 0
    }
  }
  render(f: Frame) {
    const renderer = this.renderer
    renderer.setRenderTarget(null)
    renderer.setScissorTest(false)
    renderer.setClearColor(0, 0)
    renderer.clear()
    const k = f.split,
      s = this.scale * (1 - k) + k * this.splitScale()
    const w = Math.round(W * s),
      h = Math.round(height * s)
    // Keep offscreen sizes fixed while the scissor opens, to avoid reallocating every frame.
    if (this.resized || k === 0 || k === 1) {
      if (w !== this.target.width || h !== this.target.height || this.resized) {
        this.target.setSize(w, h)
        const res = this.level > 0 ? 0.66 : 1
        this.bloom?.setSize(Math.round(w * res), Math.round(h * res))
        this.resized = false
      }
    }
    for (let i = 0; i < (k > 0 ? 2 : 1); i++) {
      const frozen = k > 0 && i === 0
      const tick = frozen ? (f.recorded?.tick ?? f.hit!.tick) : f.tick,
        point = frozen ? (f.recorded?.position ?? f.hit!.point) : f.player
      const witness = f.witness && !frozen
      const pulse = this.pulse[tick]
      this.field.player.set(...point)
      if (f.commission) this.field.center.set(W / 2, 192)
      else this.field.center.copy(this.emitter)
      this.field.update(tick, f.proof, pulse, f.showRiver)
      this.boss.animate(
        (f.commission ? 0 : tick) + f.previewTime,
        pulse,
        f.commission?.source.split('\n') ?? this.lines,
        this.active[tick],
        !!f.commission,
      )
      this.shots.draw(
        f.commission ? [] : this.cursors[i](tick),
        tick,
        point,
        this.level < 2,
        witness ? [] : f.sparks,
      )
      if (!f.commission && f.proof && (witness || f.follow) && !frozen)
        this.shots.route(f.proof.path, tick, !witness)
      renderer.setRenderTarget(this.target)
      renderer.clear()
      renderer.render(this.scene, this.camera)
      this.bloom?.render(renderer, this.target, this.target, 0, false)
      renderer.setRenderTarget(null)
      const left = Math.round(
        (this.width - w) * 0.5 +
          k * (i - 0.5) * (w + 12 * this.density) +
          (i === 1 ? (1 - k) * this.width : 0),
      )
      const bottom = Math.round((this.height - h) * 0.5)
      renderer.setViewport(left, bottom, w, h)
      renderer.setScissor(left, bottom, w, h)
      renderer.setScissorTest(true)
      const u = (this.output.material as T.ShaderMaterial).uniforms
      u.plate.value = this.target.texture
      u.player.value.set(...point)
      u.alert.value = +(frozen ? (f.recorded?.hit ?? true) : !witness && f.alert)
      u.halo.value = (frozen && f.recorded ? f.recorded.focus : f.focus) && !witness ? 6 : 9
      u.witness.value = +witness
      u.impact.value = (f.hit?.progress ?? 0) * (1 - k)
      u.reduced.value = +f.reduced
      this.output.render(renderer)
      renderer.setScissorTest(false)
    }
  }
  restore() {
    this.field.restore()
    this.resize()
  }
  dispose() {
    this.scene.traverse((node) => {
      if (node instanceof T.Mesh) {
        node.geometry.dispose()
        node.material.dispose()
        if (node instanceof T.InstancedMesh) node.dispose()
      }
    })
    this.field.dispose()
    this.boss.dispose()
    this.target.dispose()
    this.output.material.dispose()
    this.output.dispose()
    this.bloom?.dispose()
    this.renderer.dispose()
  }
}
