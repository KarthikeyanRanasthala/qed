import * as T from 'three'
import { W, type Point } from '@qed/engine'
import { planeVertex } from './field'

function shard(points: Point[], i: number) {
  const outline = new T.Shape(points.map(([x, y]) => new T.Vector2(x, y)))
  const g = new T.ExtrudeGeometry(outline, {
    depth: 4 + (i % 4),
    bevelSegments: 1,
    bevelSize: 0.34,
    bevelThickness: 1.1,
  })
  const rock = new T.ShaderMaterial({
    uniforms: { index: { value: i }, forge: { value: 0 } },
    vertexShader: `
      varying vec3 N,P;
      void main(){
        N=normalMatrix*normal;
        P=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 N,P;
      uniform float index,forge;
      void main(){
        vec3 n=normalize(N);
        float noise=fract(sin(dot(floor(P.xy*4.),vec2(18.62,17.21)))*2753.);
        float light=dot(n,normalize(vec3(-.4,1.,.2)));
        float fleck=step(.982,noise)*.16;
        vec3 c=vec3(.048,.079,.141)*(.04+max(0.,light)*1.6+.37*fract(index*.4)+.13*noise);
        c+=vec3(.47,.6,.84)*pow(max(0.,light),6.);
        c+=vec3(1.,.47,.085)*(fleck+(1.-smoothstep(.25,.95,n.z))*(.32+1.9*max(0.,-light)));
        c+=forge*vec3(2.6,.53,.043)*pow(1.-abs(n.z),2.)*(.37+.63*max(0.,-n.y));gl_FragColor=vec4(c,1.);
      }`,
  })
  return new T.Mesh(g, rock)
}

// Broken rhombus. Positive y points towards the crown.
const pieces: Point[][] = [
  [
    [-10, 12],
    [0, 26],
    [8, 15],
    [2, 8],
  ],
  [
    [-11, 11],
    [1, 7],
    [-8, -3],
    [-15, 1],
  ],
  [
    [10, 14],
    [16, 2],
    [6, -9],
    [2, 6],
  ],
  [
    [-7, -4],
    [1, 5],
    [5, -11],
    [0, -25],
  ],
  [
    [-13, -2],
    [-8, -5],
    [-3, -21],
  ],
  [
    [7, -10],
    [15, -2],
    [3, -20],
  ],
  [
    [-18, 3],
    [-21, 12],
    [-15, 9],
  ],
  [
    [18, 0],
    [16, 12],
    [22, 14],
  ],
  [
    [-21, 0],
    [-18, -3],
    [-14, -13],
  ],
  [
    [18, -4],
    [23, 2],
    [17, -10],
  ],
  [
    [-32, 3],
    [-27, 0],
    [-29, -3],
  ],
  [
    [31, 2],
    [27, 0],
    [30, -3],
  ],
  [
    [-8, 21],
    [-14, 17],
    [-12, 14],
  ],
  [
    [13, 19],
    [10, 17],
    [14, 13],
  ],
]
export class Obelisk {
  group = new T.Group()
  private atlas = document.createElement('canvas')
  private glyphs = new T.CanvasTexture(this.atlas)
  private shards = pieces.map(shard)
  private last = ''
  private uniforms = { glyph: { value: this.glyphs }, pulse: { value: 0 } }
  private face = new T.Mesh(
    new T.PlaneGeometry(18, 25),
    new T.ShaderMaterial({
      vertexShader: planeVertex,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      fragmentShader: `
      varying vec2 vUv; uniform sampler2D glyph; uniform float pulse;
      void main(){
        float f=texture2D(glyph,vUv).a;
        // A dark engraved recess, with narrow bevels catching the light.
        vec2 p=abs((vUv-vec2(.5,.593))*vec2(216.,300.));
        float d=p.x/64.+p.y/97.;
        float lip=1.-smoothstep(.045,.12,abs(d-1.11));
        float inset=1.-smoothstep(.94,1.12,d);
        vec3 base=vec3(.004,.006,.013)+lip*vec3(.46,.23,.09);
        gl_FragColor=vec4(mix(base,vec3(4.2,1.49,.075)*(1.+pulse),f),max(max(lip,inset),f));
      }`,
    }),
  )
  constructor() {
    this.atlas.width = 216
    this.atlas.height = 300
    this.glyphs.anisotropy = 4
    this.group.scale.set(1.23, 1.03, 1)
    this.group.add(...this.shards, this.face)
    this.face.position.z = 10
    this.group.position.set(W / 2, 31, -18)
  }
  animate(t: number, pulse: number, lines: string[], active: number, writing = false) {
    const phase = t * 0.018
    this.group.position.y = writing ? -192 + 4 * Math.sin(phase) : 31 + Math.sin(phase) * 1.1
    this.group.scale.set(writing ? 3.45 : 1.23, writing ? 3.14 : 1.03, writing ? 2.4 : 1)
    this.group.rotation.y = (writing ? 0.86 : 0.17) * Math.sin(phase * 0.7)
    this.uniforms.pulse.value = writing ? 1 + Math.sin(phase * 3) : pulse
    this.shards.forEach((mesh, i) => {
      mesh.material.uniforms.forge.value = writing ? 1.2 + 0.72 * Math.sin(phase * 3 + i * 0.52) : 0
      const [x, y] = pieces[i][0]
      const drift =
        (writing ? 0.59 + 0.12 * Math.sin(phase * 2) : 0.016 + 0.013 * pulse) +
        (i > 5 ? 0.09 * Math.sin(i + phase) : 0)
      mesh.position.set(x * drift, y * drift, (i % 3) * 0.4)
      mesh.rotation.set(
        0.16 * Math.sin(i * 7.3 + phase * 0.35),
        0.25 * Math.cos(i * 11.2 + phase * 0.5),
        0,
      )
    })
    const key = Number(writing) + ':' + lines.join('|') + active
    if (this.last === key) return
    this.last = key
    const ctx = this.atlas.getContext('2d')!
    ctx.globalAlpha = 1
    ctx.clearRect(0, 0, 216, 300)
    ctx.fillStyle = ctx.strokeStyle = '#fff'
    ctx.lineWidth = 7
    ctx.beginPath()
    ctx.moveTo(108, 25)
    ctx.lineTo(172, 122)
    ctx.lineTo(108, 219)
    ctx.lineTo(44, 122)
    ctx.closePath()
    ctx.stroke()
    ctx.textAlign = 'center'
    ctx.font = 'bold 94px serif'
    ctx.fillText('∃', 108, 152)
    // One inscription below the diamond, taken from the latest streamed field
    // or the currently firing part. The complete source lives on the paper.
    const last = writing
      ? lines
          .join(' ')
          .match(/[a-zA-Z]+:\s*-?\d+(?:\.\d+)?|[a-zA-Z]+\(/g)
          ?.at(-1)
      : (lines.find((_, i) => active & (1 << i)) ?? lines[0])
    if (last) {
      ctx.globalAlpha = writing ? 0.76 : active ? 1 : 0.36
      ctx.font = 'bold 36px monospace'
      ctx.fillText(last.slice(0, 10), 108, 273, 190)
    }
    this.glyphs.needsUpdate = true
  }
  dispose() {
    this.glyphs.dispose()
  }
}
