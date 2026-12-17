import * as T from 'three'
import { MAX_ALIVE, kinds, type LiveBullet, type Point, type Kind } from '@qed/engine'

const rad = Math.PI / 180
const matrix = new T.Matrix4()
const tint = { rose: new T.Color('#ff3d9a'), amber: new T.Color('#ffb000') }
const vertex = `
  varying vec3 N,local,hue;
  varying vec2 coord,arena;
  void main(){
    vec4 point=instanceMatrix*vec4(position,1.);
    arena=vec2(point.x,-point.y);
    local=position;coord=uv;hue=instanceColor;
    N=normalize(mat3(instanceMatrix)*normal);
    gl_Position=projectionMatrix*modelViewMatrix*point;
  }
`
function body(kind: Kind) {
  let geo: T.BufferGeometry
  switch (kind) {
    case 'crystal':
      geo = new T.OctahedronGeometry(1).scale(1, 0.77, 0.82)
      break
    case 'needle':
      geo = new T.ConeGeometry(0.54, 1.84, 6, 1).rotateZ(-Math.PI / 2).translate(0.08, 0, 0)
      break
    case 'crescent': {
      const blade = new T.Shape()
      blade.moveTo(-0.38, 0.84)
      blade.bezierCurveTo(1.33, 0.72, 1.33, -0.72, -0.38, -0.84)
      blade.bezierCurveTo(0.4, -0.41, 0.4, 0.41, -0.38, 0.84)
      geo = new T.ExtrudeGeometry(blade, {
        depth: 0.24,
        bevelSize: 0.07,
        bevelThickness: 0.1,
        bevelSegments: 1,
        curveSegments: 8,
      }).translate(0, 0, -0.12)
      break
    }
    case 'orb':
      geo = new T.SphereGeometry(1, 16, 10)
  }
  return batch(
    geo,
    new T.ShaderMaterial({
      vertexShader: vertex,
      defines: { [kind.toUpperCase()]: 1 },
      uniforms: { time: { value: 0 } },
      fragmentShader: `
      uniform float time;
      varying vec3 N,local,hue;
      varying vec2 arena;
      void main(){
        if(arena.y<0.)discard;
        vec3 n=normalize(N);
        float key=max(0.,dot(n,normalize(vec3(-.55,.78,.52))));
        float spec=pow(max(dot(n,normalize(vec3(-.34,.46,.82))),.0),12.);
        float rim=pow(1.-abs(n.z),2.);
        vec3 color=hue*(.76+4.2*key+rim*1.5)+spec*.85;
        #ifdef CRYSTAL
          float cut=1.-smoothstep(.0,.18,min(abs(local.x),abs(local.y)));
          color+=vec3(1.,.4,.71)*(cut*.67+pow(max(0.,local.z),4.)*2.6);
        #endif
        #ifdef ORB
          float r=length(local.xy);
          color=hue*(1.6+1.4*rim)+vec3(2.1,1.1,.46)*exp(-r*r*(6.+1.6*sin(time*5.)))
            +hue*2.2*smoothstep(.69,.9,r);
        #endif
        #ifdef NEEDLE
          color+=vec3(2.,1.6,.66)*(.2+.8*smoothstep(-.6,.75,local.x));
        #endif
        #ifdef CRESCENT
          color+=vec3(1.7,1.1,.7)*smoothstep(.42,.82,local.x);
        #endif
        gl_FragColor=vec4(color,1.);
      }`,
    }),
    MAX_ALIVE,
  )
}

function batch(geometry: T.BufferGeometry, material: T.ShaderMaterial, cap: number) {
  const m = new T.InstancedMesh(geometry, material, cap)
  m.frustumCulled = false
  m.count = 0
  m.instanceMatrix.setUsage(T.DynamicDrawUsage)
  m.setColorAt(0, tint.rose)
  m.instanceColor!.setUsage(T.DynamicDrawUsage)
  return m
}
type Batch = ReturnType<typeof batch>
function commit(m: Batch) {
  m.instanceMatrix.needsUpdate = true
  m.instanceColor!.needsUpdate = true
}
function place(
  m: Batch,
  x: number,
  y: number,
  z: number,
  angle: number,
  w: number,
  h: number,
  color: T.Color,
) {
  const a = Math.cos(angle),
    b = Math.sin(angle)
  matrix.set(w * a, -h * b, 0, x, w * b, h * a, 0, -y, 0, 0, h, z, 0, 0, 0, 1)
  m.setMatrixAt(m.count, matrix)
  m.setColorAt(m.count++, color)
}

function trails() {
  const plane = new T.PlaneGeometry(1, 1).translate(-0.5, 0, 0)
  plane.setAttribute(
    'data',
    new T.InstancedBufferAttribute(new Float32Array(MAX_ALIVE * 4), 4).setUsage(T.DynamicDrawUsage),
  )
  const mesh = batch(
    plane,
    new T.ShaderMaterial({
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      uniforms: { player: { value: new T.Vector2() }, detail: { value: 1 } },
      vertexShader:
        'attribute vec4 data;varying vec4 params;\n' +
        vertex.replace('local=position;', 'params=data;local=position;'),
      fragmentShader: `
      varying vec2 coord,arena;
      varying vec3 hue;
      varying vec4 params;
      uniform vec2 player;
      uniform float detail;
      void main(){
        if(arena.y<0.)discard;
        float r=params.x,len=params.y,age=params.z,lance=params.w;
        vec2 offset=vec2((1.-coord.x)*(len+2.*r)-r,(coord.y-.5)*2.*r);
        float edge=abs(length(offset)-r);
        float ring=(1.-smoothstep(.02,.62,edge))*.65;
        float u=clamp((offset.x-r)/max(.01,len),0.,1.);
        float taper=1.-u;
        float line=abs(offset.y)/r;
        float shaft=exp(-line*line*6./max(.05,taper))*taper*taper*step(.0,offset.x);
        float filament=0.;
        if(detail>0.)filament=exp(-abs(line-.6*taper)*11.)*taper*.14;
        float value=(shaft*(1.28+lance*1.88)+filament)*age+ring;
        value*=smoothstep(4.,8.,distance(player,arena));
        gl_FragColor=vec4(hue*value,1.);
      }`,
    }),
    MAX_ALIVE,
  )
  mesh.renderOrder = 2
  return mesh
}

export interface Spark {
  x: number
  y: number
  born: number
  angle: number
  speed: number
}
const cyan = new T.Color(0.04, 1.9, 2.6),
  gold = new T.Color(4, 1.68, 0.18),
  attenuated = new T.Color()
export class Shots {
  private bodies = {
    crystal: body('crystal'),
    needle: body('needle'),
    crescent: body('crescent'),
    orb: body('orb'),
  }
  private tails = trails()
  private lines = batch(
    new T.PlaneGeometry(1, 1),
    new T.ShaderMaterial({
      vertexShader: vertex,
      blending: T.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      fragmentShader: `
      varying vec2 coord;
      varying vec3 hue;
      void main(){
        float d=abs(coord.y-.5);
        gl_FragColor=vec4(hue*(exp(-d*14.)+.13*exp(-d*4.)),1.);
      }`,
    }),
    512,
  )
  constructor(scene: T.Scene) {
    this.lines.renderOrder = 3
    scene.add(...Object.values(this.bodies), this.tails, this.lines)
  }
  draw(live: readonly LiveBullet[], t: number, player: Point, detail: boolean, sparks: Spark[]) {
    for (const k of kinds) {
      const m = this.bodies[k]
      m.count = 0
      m.material.uniforms.time.value = t / 60
    }
    const tails = this.tails,
      data = tails.geometry.getAttribute('data')
    tails.count = 0
    tails.material.uniforms.player.value.set(...player)
    tails.material.uniforms.detail.value = +detail
    for (const p of live) {
      const b = p.bullet,
        angle = -b.angle * rad,
        r = b.r,
        age = t - b.birth,
        kind = b.kind
      const color = tint[b.color],
        speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy)
      const length = Math.min(16, speed * (kind === 'needle' ? 6 : 3.7), age * speed)
      const opacity = Math.min(1, age / 4) * (0.46 + 0.54 * Math.exp(-age / 70))
      data.setXYZW(tails.count, r, length, opacity, +(kind === 'needle'))
      place(
        tails,
        p.x + r * Math.cos(angle),
        p.y - r * Math.sin(angle),
        3,
        angle,
        length + 2 * r,
        2 * r,
        color,
      )
      place(
        this.bodies[kind],
        p.x,
        p.y,
        1 + p.id * 0.0001,
        kind === 'needle' ? angle : -p.rotation * rad,
        r,
        r,
        color,
      )
    }
    data.needsUpdate = true
    for (const k of kinds) commit(this.bodies[k])
    commit(tails)
    this.lines.count = 0
    for (const s of sparks) {
      const a = t - s.born
      if (a < 0 || a > 15) continue
      const d = 4 + s.speed * a * (1 - a * 0.023)
      place(
        this.lines,
        s.x + d * Math.cos(s.angle),
        s.y - d * Math.sin(s.angle) + 0.013 * a * a,
        9,
        s.angle,
        5 - a * 0.22,
        3,
        attenuated.copy(gold).multiplyScalar(1 - a / 15),
      )
    }
    commit(this.lines)
  }
  route(path: readonly Point[], t: number, guide: boolean) {
    let length = 0,
      next = 12
    const step = guide ? 1 : -1
    for (
      let j = t + step;
      j >= 0 && j < path.length && Math.abs(j - t) <= (guide ? 24 : 180);
      j += step
    ) {
      const [x, y] = path[j - step],
        [u, v] = path[j]
      const d = Math.hypot(u - x, v - y)
      if (!d) continue
      const angle = Math.atan2(y - v, u - x)
      const color = attenuated
        .copy(cyan)
        .multiplyScalar((guide ? 0.8 : 1.12) * Math.max(0, 1 - length / 110))
      place(this.lines, (x + u) * 0.5, (y + v) * 0.5, 6, angle, d + 0.3, 6, color)
      if (length + d >= next) {
        const a = guide ? angle : angle + Math.PI
        color.multiplyScalar(1.75)
        for (const sign of [-1, 1]) {
          const dir = a + sign * 0.64
          place(this.lines, u - 2.65 * Math.cos(dir), v + 2.65 * Math.sin(dir), 6, dir, 6.6, 4.5, color)
        }
        next += 19
      }
      length += d
      if (length > 96) break
    }
    if (guide) {
      const [x, y] = path[Math.min(t + 24, path.length - 1)]
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI * 0.5
        place(this.lines, x + 4 * Math.cos(a), y - 4 * Math.sin(a), 6, a + Math.PI * 0.5, 8, 3, cyan)
      }
    }
    commit(this.lines)
  }
}
