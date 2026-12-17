import * as T from 'three'
import { W, H, VISUAL_COLS as cols, VISUAL_ROWS as rows, VISUAL_FRAMES } from '@qed/engine'
import type { Certificate } from '../source'

export const HEAD = 64,
  height = H + HEAD
export const planeVertex = `
  varying vec2 vUv;
  void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }
`
const tex = () => {
  const map = new T.DataTexture(new Uint8Array(rows * cols), cols, rows, T.RedFormat)
  map.magFilter = map.minFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

export class Field {
  private maps = [tex(), tex(), tex(), tex()]
  private proof?: Certificate
  private at = -1
  private u = {
    a: { value: this.maps[0] },
    b: { value: this.maps[1] },
    wa: { value: this.maps[2] },
    wb: { value: this.maps[3] },
    blend: { value: 0 },
    time: { value: 0 },
    pulse: { value: 0 },
    river: { value: 0 },
    player: { value: new T.Vector2() },
    center: { value: new T.Vector2() },
  }
  mesh = new T.Mesh(
    new T.PlaneGeometry(W, height),
    new T.ShaderMaterial({
      uniforms: this.u,
      vertexShader: planeVertex,
      depthWrite: false,
      fragmentShader: `
    varying vec2 vUv;
    uniform sampler2D a,b,wa,wb;
    uniform float blend,time,pulse,river;
    uniform vec2 player,center;
    float hash(vec2 p){
      vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
      p3+=dot(p3,p3.yzx+33.33);
      return fract((p3.x+p3.y)*p3.z);
    }
    float noise(vec2 p){
      vec2 f=fract(p),i=floor(p);
      f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
    }
    float sdf(vec2 uv){return (mix(texture2D(a,uv).r,texture2D(b,uv).r,blend)-.5)*64.;}
    float stroke(float d,float w){return 1.-smoothstep(w,w+max(fwidth(d),.5),abs(d));}
    void main(){
      vec2 p=vec2(vUv.x*384.,448.-vUv.y*512.);
      vec2 uv=p/vec2(384.,448.);
      vec2 c=p-center;
      float r=length(c),theta=atan(c.y,c.x);
      float vignette=clamp(1.-length((uv-.5)*1.6),.0,1.);
      float grain=hash(floor(gl_FragCoord.xy));
      float nebula=noise(p*.008)+.5*noise(p*.032+13.)+.24*noise(p*.086);
      vec3 col=vec3(.001,.0015,.003)+vec3(.001,.002,.004)*(nebula+.8*vignette);
      vec2 cell=abs(mod(p+16.,32.)-16.);
      float grid=stroke(min(cell.x,cell.y),.03);
      float crosshair=grid*step(max(cell.x,cell.y),2.4);
      vec2 stars=p/9., st=floor(stars);
      float seed=hash(st);
      float star=1.-smoothstep(.0,.095,length(fract(stars)-vec2(hash(st+12.),hash(st+72.))));
      col+=step(.84,seed)*star*vec3(.31,.28,.24)*(.65+.35*sin(time+seed*200.));
      // Engraved polar plate and graduated measuring arcs.
      float graduations=step(.89,cos(theta*96.))*step(abs(r-122.),2.6);
      float geometry=stroke(r-120.,.06)+stroke(r-124.,.02)+stroke(r-76.,.05)
        +.5*stroke(r-182.,.1)+.55*stroke(r-35.,.04)+graduations
        +.44*stroke(sin(theta*6.)*r,.1)*step(1.,r)*step(r,182.);
      if(p.y>=0.){
        col+=vec3(.01,.016,.022)*(grid*.48+crosshair+stroke(p.x-192.,.1)*.38);
        col+=vec3(.029,.023,.013)*geometry;
        if(river>0.){
          vec2 s=vec2(1./48.,1./56.);
          float d=sdf(uv);
          float w=max(fwidth(d),.75);
          float coverage=smoothstep(-w,w,d);
          vec2 grad=vec2(sdf(uv+vec2(s.x,0))-sdf(uv-vec2(s.x,0)),
                         sdf(uv+vec2(0,s.y))-sdf(uv-vec2(0,s.y)));
          vec2 tangent=vec2(-grad.y,grad.x)/max(.01,length(grad));
          vec2 q=p-tangent*mod(time*6.,120.);
          float flow=.5+.28*sin(q.x*.22+q.y*.11+time*1.4)+.22*sin(q.y*.36-q.x*.095-time*2.3);
          float width=mix(texture2D(wa,uv).r,texture2D(wb,uv).r,blend)*32.;
          float pinch=1.-smoothstep(8.,24.,width);
          float rim=exp(-abs(d)*1.85/w);
          float bank=exp(-abs(d)*.15);
          float intensity=(.6+.4*flow)*(.4+.6*smoothstep(4.,21.,length(p-player)));
          col+=vec3(.0,.009,.015)*coverage*(.45+nebula*.65);
          col+=vec3(.0,.51,.65)*intensity*(rim*(.15+.63*pinch)+bank*(.027+.12*pinch));
          col+=vec3(.0,.024,.039)*coverage*bank*pow(flow,3.);
        }
      }else{
        col*=smoothstep(-64.,-2.,p.y);
        vec2 h=p-vec2(192.,-31.);
        float l=length(h);
        float halo=stroke(l-28.,.05)+stroke(l-30.,.05)*step(.3,sin(atan(h.y,h.x)*48.))
          +.45*stroke(l-24.,.1)+.4*stroke(l-49.,.02)*step(abs(h.y),14.);
        float ph=atan(h.y,h.x);
        halo+=stroke(l-37.,.08)*step(.94,cos(ph*12.)) + .38*stroke(l-42.,.06)*step(abs(h.y),21.);
        halo+=.28*stroke(abs(h.y)-2.,.1)*step(abs(h.x),70.)*step(42.,abs(h.x));
        col+=vec3(.42,.22,.049)*halo;
        col+=vec3(.11,.07,.03)*stroke(h.y,.06)*smoothstep(0.,70.,132.-abs(h.x));
        col+=vec3(.64,.195,.012)*exp(-l*.12)*(.8+pulse);
      }
      // Shallow fan of dust-lit shafts, fading behind the play plane.
      float depth=max(1.,p.y+36.);
      float angle=(p.x-192.)/(depth+8.);
      float ray=exp(-angle*angle*2.6)*exp(-depth*.018)*smoothstep(-39.,-15.,p.y);
      col+=vec3(.19,.077,.014)*ray*(.5+.5*nebula+.36*noise(vec2(angle*35.,time*.19)))*(.8+.48*pulse);
      col+=vec3(.0016,.002,.003)*(grain-.5);
      gl_FragColor=vec4(col,1.);
    }`,
    }),
  )
  constructor() {
    this.mesh.position.set(W / 2, HEAD - height / 2, -55)
    this.mesh.renderOrder = -10
  }
  update(t: number, proof: Certificate | undefined, pulse: number, show: boolean) {
    const i = Math.floor(t / 2),
      n = rows * cols
    if (proof && (proof !== this.proof || i !== this.at)) {
      this.at = i
      this.proof = proof
      this.maps.forEach((map, k) => {
        const src = k < 2 ? proof.distance : proof.width
        const start = Math.min(VISUAL_FRAMES - 1, i + (k % 2)) * n
        map.image.data!.set(src.subarray(start, start + n))
        map.needsUpdate = true
      })
    }
    this.u.blend.value = t / 2 - i
    this.u.time.value = t / 60
    this.u.pulse.value = pulse
    this.u.river.value = proof && show ? 1 : 0
  }
  get player() {
    return this.u.player.value
  }
  get center() {
    return this.u.center.value
  }
  restore() {
    for (const m of this.maps) m.needsUpdate = true
  }
  dispose() {
    for (const m of this.maps) m.dispose()
  }
}
