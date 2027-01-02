/**
 * A small 3D stage drawn straight with WebGL2 (no library), and the two
 * scenes of The Brew on it: the opening and the brewing line. A line is
 * told by `step`: 0 is the whole line, then one number per station.
 * Other bars bring their own stations (see ribs-gl.ts).
 */

/** The moment shown to people who prefer less motion. */
export const STILL = 9;

export type V3 = [number, number, number];
export type P2 = [number, number];
export type Mat = Float32Array;

export interface Label {
  step: number;
  at: V3;
  text: string;
}

export const hex = (h: string): V3 => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16) / 255) as V3;
export const clamp = (x: number) => Math.min(1, Math.max(0, x));
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/* --------------------------------- matrices -------------------------------- */

export function mul(a: Mat, b: Mat): Mat {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) {
        s += (a[k * 4 + r] ?? 0) * (b[c * 4 + k] ?? 0);
      }
      o[c * 4 + r] = s;
    }
  }
  return o;
}
/** Bigger or smaller, the same on every side. */
export const size = (m: Mat, s: number) => mul(m, new Float32Array([s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1]));
export const move = (x: number, y: number, z: number) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
export function turn(axis: "x" | "y" | "z", a: number): Mat {
  const c = Math.cos(a);
  const s = Math.sin(a);
  if (axis === "x") {
    return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
  }
  if (axis === "y") {
    return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
  }
  return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/* --------------------------------- geometry -------------------------------- */

/** Half the opening of the cutaway, in radians (0 faces the viewer). */
const CUT = 0.95;
const END = Math.PI * 2 - CUT;

export class Geo {
  v: number[] = [];
  i: number[] = [];
  vert(p: V3, n: V3, u = 0, w = 0) {
    this.v.push(...p, ...n, u, w);
    return this.v.length / 8 - 1;
  }
  quad(a: number, b: number, c: number, d: number) {
    this.i.push(a, b, c, a, c, d);
  }
}

/** Turns a profile (radius, height) around the vertical axis. */
export function lathe(p: P2[], from = 0, to = Math.PI * 2, g = new Geo(), side = 1) {
  // Bigger things get more sides, so their outline stays round up close
  const widest = Math.max(...p.map((q) => q[0]));
  const seg = Math.max(12, Math.round(((to - from) / (Math.PI * 2)) * Math.min(144, 28 + widest * 96)));
  const ns = p.slice(1).map((b, k): P2 => {
    const a = p[k] as P2;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [((b[1] - a[1]) / l) * side, (-(b[0] - a[0]) / l) * side];
  });
  const blend = (a: P2, b?: P2): P2 => {
    if (!b || a[0] * b[0] + a[1] * b[1] < 0.6) {
      return a;
    }
    const l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
    return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
  };
  ns.forEach((n, k) => {
    const ends: [P2, P2][] = [
      [p[k] as P2, blend(n, ns[k - 1])],
      [p[k + 1] as P2, blend(n, ns[k + 1])],
    ];
    const rows = ends.map(([q, m]) =>
      Array.from({ length: seg + 1 }, (_, j) => {
        const a = mix(from, to, j / seg);
        return g.vert([q[0] * Math.sin(a), q[1], q[0] * Math.cos(a)], [m[0] * Math.sin(a), m[1], m[0] * Math.cos(a)], j / seg, q[1]);
      })
    );
    const [lo, hi] = rows as [number[], number[]];
    for (let j = 0; j < seg; j++) {
      g.quad(lo[j] as number, lo[j + 1] as number, hi[j + 1] as number, hi[j] as number);
    }
  });
  return g;
}

/** Rounds a profile's corners (Chaikin), keeping its two ends. */
export function round(p: P2[], times = 2): P2[] {
  let out = p;
  for (let n = 0; n < times; n++) {
    out = out.flatMap((a, k): P2[] => {
      const b = out[k + 1];
      if (!b) {
        return [a];
      }
      const at = (t: number): P2 => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
      return [...(k === 0 ? [a] : [at(0.25)]), ...(k === out.length - 2 ? [] : [at(0.75)])];
    });
  }
  return out;
}

/** Flat faces closing a cutaway, between two profiles. */
function caps(outer: P2[], inner: P2[], g = new Geo()) {
  for (const [a, s] of [
    [CUT, -1],
    [Math.PI * 2 - CUT, 1],
  ] as P2[]) {
    const n: V3 = [Math.cos(a) * s, 0, -Math.sin(a) * s];
    const at = (q: P2) => g.vert([q[0] * Math.sin(a), q[1], q[0] * Math.cos(a)], n, q[0], q[1]);
    for (let k = 0; k < outer.length - 1; k++) {
      g.quad(at(outer[k] as P2), at(outer[k + 1] as P2), at(inner[k + 1] as P2), at(inner[k] as P2));
    }
  }
  return g;
}

/** The profile moved inwards by the wall's thickness. */
function inset(p: P2[], th: number): P2[] {
  return p.map((q, k) => {
    const a = p[Math.max(0, k - 1)] as P2;
    const b = p[Math.min(p.length - 1, k + 1)] as P2;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [Math.max(0, q[0] - ((b[1] - a[1]) / l) * th), q[1] + ((b[0] - a[0]) / l) * th];
  });
}

/** A block with finely rounded edges, so they catch the light. */
export function box(w: number, h: number, d: number) {
  const g = new Geo();
  const s: V3 = [w / 2, h / 2, d / 2];
  const b = Math.min(0.014, Math.min(...s) * 0.4);
  const ids = new Map<string, number>();
  // One corner of the block, as seen by the face that looks along `axis`
  const at = (axis: number, c: V3) => {
    const key = `${axis}${c}`;
    let id = ids.get(key);
    if (id === undefined) {
      const p = c.map((k, i) => k * ((s[i] ?? 0) - (i === axis ? 0 : b))) as V3;
      const n = c.map((k, i) => (i === axis ? k : 0)) as V3;
      id = g.vert(p, n, c[(axis + 1) % 3], c[(axis + 2) % 3]);
      ids.set(key, id);
    }
    return id;
  };
  const corner = (axis: number, a: number, u: number, v: number) => {
    const c: V3 = [0, 0, 0];
    c[axis] = a;
    c[(axis + 1) % 3] = u;
    c[(axis + 2) % 3] = v;
    return c;
  };
  for (const axis of [0, 1, 2]) {
    const next = (axis + 1) % 3;
    for (const a of [-1, 1]) {
      g.quad(at(axis, corner(axis, a, -1, -1)), at(axis, corner(axis, a, 1, -1)), at(axis, corner(axis, a, 1, 1)), at(axis, corner(axis, a, -1, 1)));
      for (const u of [-1, 1]) {
        const [p, q] = [corner(axis, a, u, -1), corner(axis, a, u, 1)];
        g.quad(at(axis, p), at(axis, q), at(next, q), at(next, p));
        if (axis === 0) {
          for (const c of [p, q]) {
            g.i.push(at(0, c), at(1, c), at(2, c));
          }
        }
      }
    }
  }
  return g;
}

export const cylinder = (r: number, h: number) =>
  lathe([
    [0, 0],
    [r, 0],
    [r, h],
    [0, h],
  ]);

/** Sides of a pipe. */
const SIDES = 22;

/** A pipe through the points, with rounded corners. u runs along it. */
export function pipe(points: V3[], r: number, closed = false) {
  const path: V3[] = [];
  points.forEach((p, k) => {
    const a = points[k - 1];
    const b = points[k + 1];
    if (!(a && b) || closed) {
      path.push(p);
      return;
    }
    const cut = (q: V3): V3 => {
      const d = sub(q, p);
      const l = Math.hypot(...d);
      const m = Math.min(0.35, l / 2) / l;
      return [p[0] + d[0] * m, p[1] + d[1] * m, p[2] + d[2] * m];
    };
    const s = cut(a);
    const e = cut(b);
    for (let j = 0; j <= 14; j++) {
      const t = j / 14;
      path.push([0, 1, 2].map((i) => (1 - t) ** 2 * (s[i] ?? 0) + 2 * t * (1 - t) * (p[i] ?? 0) + t * t * (e[i] ?? 0)) as V3);
    }
  });
  const g = new Geo();
  const len = [0];
  for (let k = 1; k < path.length; k++) {
    len.push((len[k - 1] ?? 0) + Math.hypot(...sub(path[k] as V3, path[k - 1] as V3)));
  }
  const total = len.at(-1) || 1;
  const first = norm(sub(path[1] as V3, path[0] as V3));
  let up: V3 = Math.abs(first[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1];
  const rows = path.map((p, k) => {
    // A closed ring's two ends look the same way, so no seam shows
    const last = path.length - 1;
    const [before, after] = closed ? [k === 0 ? last - 1 : k - 1, k === last ? 1 : k + 1] : [Math.max(0, k - 1), Math.min(last, k + 1)];
    const dir = norm(sub(path[after] as V3, path[before] as V3));
    const x = norm(cross(up, dir));
    up = norm(cross(dir, x));
    return Array.from({ length: SIDES + 1 }, (_, j) => {
      const a = (j / SIDES) * Math.PI * 2;
      const n = [0, 1, 2].map((i) => Math.cos(a) * (x[i] ?? 0) + Math.sin(a) * (up[i] ?? 0)) as V3;
      return g.vert([p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r], n, (len[k] ?? 0) / total, len[k]);
    });
  });
  for (let k = 0; k < rows.length - 1; k++) {
    const a = rows[k] as number[];
    const b = rows[k + 1] as number[];
    for (let j = 0; j < SIDES; j++) {
      g.quad(a[j] as number, a[j + 1] as number, b[j + 1] as number, b[j] as number);
    }
  }
  return g;
}

export const ring = (r: number, y: number, from = 0, to = Math.PI * 2) =>
  Array.from({ length: 97 }, (_, k): V3 => [Math.sin(mix(from, to, k / 96)) * r, y, Math.cos(mix(from, to, k / 96)) * r]);

/* --------------------------------- shaders --------------------------------- */

const KIND = { matte: 0, metal: 1, mash: 2, beer: 3, glass: 4, flow: 5, mesh: 6, floor: 7, foam: 8, grooved: 9, pint: 10, tumbler: 11, grain: 12, leaf: 13, meat: 14, ember: 15, bath: 16, hop: 17 } as const;
type Kind = keyof typeof KIND;
/** See-through materials, drawn last. */
const CLEAR = new Set<Kind>(["glass", "tumbler", "bath"]);

const VS = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aU;
uniform mat4 uVP, uM; out vec3 vP, vN, vL; out vec2 vU;
void main(){ vec4 w=uM*vec4(aP,1.); vP=w.xyz; vN=mat3(uM)*aN; vL=aP; vU=aU; gl_Position=uVP*w; }`;

/** One program per material: `K` is its kind, SHADE is 1 where the sun casts shadows. */
const FS = `
precision highp float; precision highp int;
in vec3 vP, vN, vL; in vec2 vU; out vec4 o;
uniform vec3 uCam, uColor, uBg; uniform float uT, uClip, uA, uFocus, uFog;
uniform vec4 uShadow[9]; uniform vec2 uReach;
uniform sampler2D uTex;
#if SHADE
uniform highp sampler2DShadow uMap; uniform mat4 uSun; uniform vec2 uSoft;
/* 1 in the sun, 0 in the shade, soft in between */
float sun(vec3 n){ vec3 s=(uSun*vec4(vP+n*.03,1.)).xyz*.5+.5; if(any(greaterThan(abs(s-.5),vec3(.495)))) return 1.; s.z-=.002;
  return (texture(uMap,s)+texture(uMap,s+vec3(uSoft*vec2(.9,.4),0.))+texture(uMap,s+vec3(uSoft*vec2(-.4,.9),0.))
    +texture(uMap,s+vec3(uSoft*vec2(-.9,-.4),0.))+texture(uMap,s+vec3(uSoft*vec2(.4,-.9),0.)))*.2; }
#else
float sun(vec3 n){ return 1.; }
#endif
float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
/* Smooth noise from a texture: it calms down by itself when far away */
float ns(vec2 p){ vec2 i=floor(p),f=p-i; f=f*f*(3.-2.*f); return texture(uTex,(i+f+.5)/256.).r; }
/* A photo studio: warm floor, bright ceiling, two softboxes, one dark flag */
vec3 studio(vec3 r){
  vec3 c=mix(vec3(.62,.56,.49),vec3(1.,.98,.94),smoothstep(-.35,.5,r.y));
  float a=atan(r.x,r.z);
  c+=vec3(1.,.97,.9)*.62*smoothstep(.30,.17,abs(a-.75))*smoothstep(-.6,-.1,r.y);
  c+=vec3(1.,.95,.88)*.4*smoothstep(.19,.10,abs(a+1.15));
  c*=1.-.42*smoothstep(.5,.12,abs(a+.35))*smoothstep(.9,.2,abs(r.y));
  c*=1.-.28*smoothstep(.5,.15,abs(a-1.75));
  return c; }
/* Clean round bubbles: a thin skin with a glint */
float bubbles(vec2 q,float sp,float sc){
  q*=sc; float w=fwidth(q.x)+fwidth(q.y), col=floor(q.x); q.y-=uT*sp*(.6+.8*h2(vec2(col,3.)));
  vec2 id=vec2(col,floor(q.y)), f=fract(q)-.5; float r=h2(id), z=h2(id+7.);
  f.x+=(r-.5)*.5; float R=.05+.2*z*z, d=length(f);
  float skin=smoothstep(w+.03,.0,abs(d-R)), body=smoothstep(R+w*.5,R-w*.5,d), glint=smoothstep(R*.32+w*.5,R*.32-w*.5,length(f-R*vec2(-.38,.42)));
  return step(.42,r)*(skin*.5+body*.16+glint*.8)*smoothstep(1.2,.4,w); }
void main(){
  vec3 n=normalize(vN), v=normalize(uCam-vP); if(dot(n,v)<0.) n=-n;
#if K==2||K==3||K==8||K==10||K==16
  if(vP.y>uClip) discard;
#endif
  vec3 L=normalize(vec3(.45,.8,.6)); float dif=max(dot(n,L),0.), hemi=.5+.5*n.y, sh=sun(n); dif*=sh;
  float light=.56+.18*hemi+.36*dif, fr=pow(1.-max(dot(n,v),0.),4.);
  light*=mix(.86,1.,sh);
  vec3 c=uColor; float a=1.;
  /* Flat on a cut face, seen from above on a surface */
  vec2 q=abs(n.y)>.5?vL.xz:vec2(length(vL.xz)*(vL.x>0.?1.:-1.),vL.y);
#if K==7
  float s=0.; for(int i=0;i<9;i++){ vec4 k=uShadow[i]; vec2 d=(vP.xz-k.xy)/vec2(1.,.8); s=max(s,k.w*smoothstep(k.z*1.7,k.z*.35,length(d))); }
  s=clamp(s*.72+(1.-sh)*.3,0.,1.); c=mix(uBg,uBg*vec3(.60,.53,.46),s*.85);
#elif K==1||K==6||K==9
#if K==6
  vec2 g=fract(vL.xz*11.)-.5; float gw=fwidth(vL.x*11.)+fwidth(vL.z*11.); a=mix(.7,smoothstep(.27-gw*.5,.27+gw*.5,length(g)),smoothstep(1.,.4,gw)); if(a<.02) discard;
#endif
  /* Brushed metal: fine lines around the turn that stretch the light */
  float br=ns(vec2(vU.x*5.,vL.y*330.))-.5, wave=ns(vec2(vU.x*9.,vL.y*2.5))-.5;
  vec3 r=reflect(-v,n); r.y+=br*.045+wave*.05; r=normalize(r);
  c=uColor*studio(r)*(.86+.24*dif)*(1.+br*.045); c*=mix(.80,1.,sh); c+=fr*.2*mix(.5,1.,sh);
  c+=vec3(1.,.96,.88)*pow(max(dot(r,L),0.),90.)*.5*sh;
#if K==9
  float gv=vU.x*24., gd=fwidth(gv); c*=mix(.8,.45+.6*smoothstep(-.35,.55,sin(gv*6.2832)),smoothstep(.7,.25,gd)*step(.262,length(vL.xz)));
#endif
#elif K==2
  /* Grain: every kernel has its own tone and a shaded side */
  mat2 lean=mat2(.8,.6,-.6,.8); vec2 k=q*vec2(1.9,1.35)+vec2(0.,uT*.012);
  vec4 g=texture(uTex,k), m=texture(uTex,lean*k*1.27+.37);
  float bulk=ns(q*7.+3.), top=smoothstep(.55,.15,g.g);
  vec3 low=uColor*(.42+.34*m.b)*(1.1-.55*m.g), high=uColor*(.74+.42*g.b)*(1.12-.5*g.g)+vec3(.10,.085,.05)*smoothstep(.2,.0,g.g);
  c=mix(low,high,smoothstep(.02,.16,g.a)*smoothstep(.78,.5,g.g)); c*=(.92+.24*bulk)*(light+.12)*(1.+.06*top);
#elif K==3
  c=uColor*(.80+.2*hemi+.2*dif); c*=.74+.4*smoothstep(uClip-1.7,uClip,vP.y);
  c*=.90+.16*smoothstep(.0,1.1,length(vL.xz)); c+=uColor*vec3(.5,.42,.3)*.22*ns(vec2(q.x*2.5+uT*.1,q.y*1.4-uT*.12));
  c=mix(c,vec3(1.,.95,.82),clamp(bubbles(q,uA*2.6,11.)*.75+bubbles(q+4.3,uA*2.,21.)*.55,0.,1.));
  c=mix(c,vec3(1.,.93,.74),.6*smoothstep(.03,.012,uClip-vP.y)); c+=fr*.1;
#elif K==4
  vec3 r=reflect(-v,n); float s=smoothstep(.93,.985,dot(r,L))*sh;
  a=.07+.62*pow(1.-max(dot(n,v),0.),3.)+s*.7; c=mix(mix(vec3(.80,.77,.71),studio(r),.55),vec3(1.),s);
#elif K==5
  if(vU.x>uA) discard;
  float f=max(dot(n,v),0.); c=uColor*(.62+.5*f)*(.92+.1*sin(vU.y*7.-uT*6.))*(.8+.3*light);
  c+=vec3(1.,.95,.82)*(pow(max(dot(reflect(-v,n),L),0.),30.)*.55*sh+bubbles(vec2(atan(n.y,n.z+n.x)*.062,-vU.y),1.5,20.)*.25);
#elif K==8
  /* Foam: packed tiny bubbles */
  q=vec2(vP.x+vP.z*.55,vP.y-vP.z*.8); vec4 g=texture(uTex,q*2.6+uT*.002), m=texture(uTex,mat2(.8,.6,-.6,.8)*q*6.1+.21);
  c=uColor*(1.+.06*g.b)*(1.-.05*smoothstep(.16,.0,g.a)-.05*smoothstep(.2,.0,m.a)-.05*g.g)*(.94+.12*ns(q*6.))*(.82+.14*hemi+.1*dif);
#elif K==10
  /* Beer in a glass: light comes through, deeper in the middle */
  float f=max(dot(n,v),0.); float up=smoothstep(uClip-1.7,uClip,vP.y);
  c=mix(uColor*vec3(1.08,1.12,1.5),uColor*vec3(.86,.66,.38),pow(f,1.4)*(1.-.62*up));
  vec2 b=vec2(atan(vL.x,vL.z)*.35,vL.y);
  c+=vec3(1.,.9,.6)*(bubbles(b,.45,19.)*.6+bubbles(b+3.7,.4,34.)*.45)*(.4+.6*f);
  c+=vec3(1.,.95,.8)*.4*smoothstep(.16,.0,abs(atan(n.x,n.z)+.62)); c*=.95+.1*n.x;
#elif K==11
  float s=smoothstep(.13,.0,abs(atan(n.x,n.z)-.72))*.55+smoothstep(.05,.0,abs(atan(n.x,n.z)+.95))*.5;
  c=mix(vec3(.62,.54,.45),vec3(1.),clamp(s*2.,0.,1.)); a=.03+.5*pow(1.-max(dot(n,v),0.),2.6)+s*.55;
  /* Cold glass: small drops outside */
  vec2 k=vec2(atan(vL.x,vL.z)*9.,vL.y*13.), id=floor(k); vec2 p=fract(k)-.5-(vec2(h2(id),h2(id+5.))-.5)*.5;
  float R=.07+.15*h2(id+9.), d=length(p); if(h2(id+2.)>.5&&uA>0.){ float in_=smoothstep(R,R-.04,d);
    c=mix(c,mix(vec3(.60,.42,.2),vec3(1.),smoothstep(-.6,.7,dot(p/R,vec2(-.6,.8)))),in_); a=mix(a,.62,in_*uA); }
#elif K==12||K==13
  /* Old engraving: ink lines on paper, thicker where the light does not reach */
  float shade=clamp(1.-light,0.,1.), l, edge;
#if K==13
  l=vU.x*1.5+.5; edge=max(smoothstep(.70,.80,abs(vU.x)),smoothstep(.86,.92,vU.y)); shade=clamp(shade*.55+.75*(1.-vU.y)-.12,0.,1.);
#else
  l=atan(vL.x,vL.z)*1.6; edge=max(smoothstep(.45,.3,dot(n,v)),smoothstep(.02,.012,abs(vL.x))*step(0.,vL.z));
#endif
  float w=fwidth(l)+.001, d=abs(fract(l)-.5)*2., k=mix(.06,.8,shade);
  float ink=max(edge,1.-smoothstep(k-w,k+w,d)); c=mix(uColor,vec3(.078,.078,.074),ink);
#elif K==14
  /* Meat: raw at 0, slow-cooked at 1, glazed at 2 */
  float cook=clamp(uA,0.,1.), glaze=clamp(uA-1.,0.,1.);
  float g=ns(vL.xz*vec2(9.,5.))*.6+ns(vL.xz*31.+vL.y*20.)*.4, fat=smoothstep(.56,.72,ns(vL.xz*vec2(4.,13.)+3.));
  vec3 raw=mix(vec3(.70,.35,.31),vec3(.90,.76,.69),fat*.75), done=mix(vec3(.50,.24,.12),vec3(.25,.11,.06),smoothstep(.35,.8,g));
  c=mix(raw,done,cook)*(.8+.35*g); c=mix(c,uColor*(.75+.5*g),glaze*.8)*(light+.12);
  vec3 r=reflect(-v,normalize(n+(g-.5)*.35)); c+=vec3(1.,.93,.82)*pow(max(dot(r,L),0.),26.)*(.12+.75*glaze)*mix(.3,1.,sh)+fr*.12*glaze;
#elif K==15
  float g=ns(vL.xz*7.+vec2(0.,uT*.35))*.6+ns(vL.xz*19.-uT*.5)*.4;
  c=mix(vec3(.20,.13,.10),mix(vec3(.86,.25,.07),vec3(1.,.74,.28),smoothstep(.5,.8,g)),smoothstep(.3,.6,g)*uA);
#elif K==16
  vec2 b=abs(n.y)>.5?vL.xz:vec2(vL.x+vL.z*.6,vL.y); c=uColor*(.95+.15*hemi);
  c+=vec3(1.,.93,.72)*(bubbles(b,.5,11.)*.7+bubbles(b+2.7,.4,21.)*.5); a=.46+.2*smoothstep(uClip-.12,uClip,vP.y);
#elif K==17
  /* A fresh hop: petals lighter at the tip, a vein down the middle */
  float side=abs(vU.x), tip=vU.y; c=uColor*mix(.5,1.3,tip)*(light+.08);
  c=mix(c,uColor*vec3(1.35,1.3,.9),smoothstep(.12,.0,side)*.35); c*=1.-.4*smoothstep(.72,1.,side);
  c+=vec3(.35,.42,.12)*fr*.4;
#else
  c=uColor*light+fr*.05;
#endif
  float fog=uFog*smoothstep(uReach.x,uReach.y,abs(vP.x-uFocus));
#if K==4||K==11||K==16
  a*=1.-fog;
#endif
  c=mix(c,uBg,fog);
  /* A grain too small to see keeps soft shades free of steps */
  o=vec4(c+(h2(gl_FragCoord.xy)-.5)/200.,a); }`;

/** What the sun sees, for the shadows. */
const SUN_VS = `#version 300 es
layout(location=0) in vec3 aP; layout(location=2) in vec2 aU; uniform mat4 uSun, uM; out float vY, vX;
void main(){ vec4 w=uM*vec4(aP,1.); vY=w.y; vX=aU.x; gl_Position=uSun*w; }`;
const SUN_FS = `#version 300 es
precision highp float; in float vY, vX; uniform float uClip, uA; void main(){ if(vY>uClip||vX>uA) discard; }`;

/** Particles: grain and hops falling, steam and bubbles rising. */
const PVS = `#version 300 es
layout(location=0) in vec4 aS;
uniform mat4 uVP; uniform vec3 uFrom, uTo, uSpread; uniform float uT, uRate, uSize, uPx; uniform int uMode;
out float vA, vR, vS;
void main(){
  float k=fract(aS.x+uT*uRate*(.8+.4*aS.y)); float m=uMode==0?k*k:k;
  vec3 p=mix(uFrom,uTo,m); float ang=aS.z*6.2832, rad=sqrt(aS.w);
  float open=uMode==1?.5+k*1.2:1.;
  p+=vec3(cos(ang)*rad,0.,sin(ang)*rad)*uSpread*open; p.y+=(aS.y-.5)*uSpread.y;
  if(uMode==1) p.x+=sin(uT*.8+aS.z*9.+k*4.)*.08;
  gl_Position=uVP*vec4(p,1.);
  gl_PointSize=max(1.,uSize*(.65+.7*aS.w)*(uMode==1?.6+1.6*k:1.)*uPx/gl_Position.w);
  vA=uMode==1?smoothstep(0.,.2,k)*smoothstep(1.,.45,k):smoothstep(0.,.04,k); vR=aS.y; vS=aS.z*6.2832+(uMode==1?uT*.15:uT*3.*(aS.y-.5)); }`;
const PFS = `#version 300 es
precision highp float; precision highp int; in float vA, vR, vS; out vec4 o; uniform vec3 uColor; uniform float uAlpha; uniform int uMode; uniform sampler2D uTex;
void main(){ vec2 q=gl_PointCoord*2.-1.; float d=length(q); if(d>1.) discard;
  float s=sin(vS), c=cos(vS); vec2 r=mat2(c,s,-s,c)*q;
  if(uMode==1){ /* Steam: a soft puff, torn by noise */
    float n=texture(uTex,r*.006+vR).r*.65+texture(uTex,r*.014+vR*3.).r*.35, e=1.-d*d;
    o=vec4(uColor,uAlpha*vA*e*e*(.35+.95*smoothstep(.2,.8,n))); return; }
  float w=fwidth(d);
  if(uMode==2){ /* A malt kernel, with its crease */
    r.x*=1.9; float k=length(r); if(k>1.) discard; float kw=fwidth(k);
    vec3 m=uColor*(.74+.34*vR)*(1.12-.4*dot(q,vec2(.4,.7)))*(1.-.4*smoothstep(.22,.05,abs(r.x)));
    o=vec4(m,uAlpha*vA*smoothstep(1.,1.-kw*1.5,k)); return; }
  /* A drop */
  float g=smoothstep(.45,.1,length(q-vec2(-.3,-.35)));
  o=vec4(uColor*(.90+.16*(1.-d))+g*.14,uAlpha*vA*smoothstep(1.,1.-w*1.5,d)); }`;

/* ---------------------------------- scene ---------------------------------- */

export interface State {
  t: number;
  step: number;
  /** 1 while the whole line is in view, 0 once a station is. */
  whole: number;
  /** How full station n is, 0 to 1. */
  fill: (n: number) => number;
  /** How far the liquid is along the pipe that arrives at station n. */
  flow: (n: number) => number;
}
interface Loaded {
  vao: WebGLVertexArrayObject;
  n: number;
  /** A ball around the mesh: centre and radius. */
  mid: V3;
  r: number;
}
interface Part {
  mesh: Loaded;
  kind: Kind;
  color: V3;
  m: Mat | ((s: State) => Mat);
  clip?: (s: State) => number;
  a?: number | ((s: State) => number);
}
interface Emitter {
  /** Drops, steam or malt. */
  mode: 0 | 1 | 2;
  from: V3;
  to: V3;
  spread: V3;
  color: V3;
  size: number;
  rate: number;
  alpha: number;
  count: number;
  on?: (s: State) => number;
}

/** What a story can put on the stage. */
export interface Kit {
  add: (g: Geo, kind: Kind, color: V3, m?: Part["m"], more?: Partial<Part>) => void;
  wall: (x: number, p: P2[], color: V3, th?: number) => void;
  content: (x: number, p: P2[], kind: Kind, color: V3, level?: (s: State) => number, a?: Part["a"]) => void;
  surface: (x: number, r: number, kind: Kind, color: V3, level: (s: State) => number) => void;
  legs: (x: number, r: number, h: number) => void;
  line: (points: V3[], color: V3, station: number) => void;
  parts: Part[];
  emitters: Emitter[];
}

/** A process told station by station: 0 is the whole line, then one per shot. */
export interface Story {
  /** Camera per step: target, distance, turn and tilt; w is the width to keep in view. */
  shots: { t: V3; d: number; yaw: number; pitch: number; w: number }[];
  labels: Label[];
  /** Soft shadows on the floor: x, z, radius, strength. Nine at most. */
  shadows: number[][];
  /** Width of the whole line. */
  span: number;
  build: (kit: Kit) => void;
}

export const STEEL: V3 = [0.9, 0.89, 0.86];
export const INNER: V3 = [0.7, 0.67, 0.62];
export const COPPER: V3 = [0.93, 0.6, 0.42];
export const EDGE = hex("#6b4a35");
const MALT = hex("#c99a55");
const MASH = hex("#d0a566");
const WORT = hex("#c9791f");
export const BEER = hex("#eda323");
export const FOAM = hex("#fff8e8");
const HOP = hex("#7fa047");
export const WOOD = hex("#7a5a45");

interface Program {
  p: WebGLProgram;
  u: (name: string) => WebGLUniformLocation | null;
}

/** Sends a program to the graphics card; `check` waits for it. */
function compile(gl: WebGL2RenderingContext, vs: string, fs: string): Program & { check: () => void } {
  const p = gl.createProgram();
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as [number, string][]) {
    const s = gl.createShader(type);
    if (!s) {
      throw new Error("no shader");
    }
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
    gl.deleteShader(s);
  }
  gl.linkProgram(p);
  const cache = new Map<string, WebGLUniformLocation | null>();
  const u = (name: string) => {
    if (!cache.has(name)) {
      cache.set(name, gl.getUniformLocation(p, name));
    }
    return cache.get(name) ?? null;
  };
  const check = () => {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const log = [gl.getProgramInfoLog(p), ...(gl.getAttachedShaders(p) ?? []).map((s) => gl.getShaderInfoLog(s))];
      throw new Error(`brewery shader: ${log.join(" ")}`);
    }
  };
  return { p, u, check };
}

export function program(gl: WebGL2RenderingContext, vs: string, fs: string): Program {
  const p = compile(gl, vs, fs);
  p.check();
  return p;
}

/** One small program per material used: much lighter than one that knows them all. */
function materials(gl: WebGL2RenderingContext, kinds: Iterable<Kind>, shade: 0 | 1) {
  const all = new Map([...new Set(kinds)].map((k) => [k, compile(gl, VS, `#version 300 es\n#define K ${KIND[k]}\n#define SHADE ${shade}\n${FS}`)] as const));
  // All sent first, so the card can prepare them side by side
  for (const p of all.values()) {
    p.check();
  }
  return all;
}

/** Noise and packed cells (kernels, foam) in one picture that repeats. */
function grainTexture(gl: WebGL2RenderingContext) {
  const n = 256;
  const cells = 16;
  let seed = 11;
  const next = () => {
    seed = (seed * 16_807) % 2_147_483_647;
    return seed / 2_147_483_647;
  };
  const dots = Array.from({ length: cells * cells }, () => [next(), next(), next()] as V3);
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const [px, py] = [((x + 0.5) / n) * cells, ((y + 0.5) / n) * cells];
      const [cx, cy] = [Math.floor(px), Math.floor(py)];
      let [one, two, tone] = [9, 9, 0];
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const dot3 = dots[((cy + j + cells) % cells) * cells + ((cx + i + cells) % cells)] as V3;
          const far = Math.sqrt((cx + i + dot3[0] - px) ** 2 + (cy + j + dot3[1] - py) ** 2);
          if (far < one) {
            two = one;
            one = far;
            tone = dot3[2];
          } else if (far < two) {
            two = far;
          }
        }
      }
      data.set([next() * 255, Math.min(1, one) * 255, tone * 255, Math.min(1, two - one) * 255], (y * n + x) * 4);
    }
  }
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  return tex;
}

const SUN_MAP = [2048, 1024] as const;
/** Where the shadows are drawn. */
function sunMap(gl: WebGL2RenderingContext) {
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, ...SUN_MAP);
  for (const [k, v] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE],
  ] as P2[]) {
    gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  const target = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, target };
}

export function uploadMesh(gl: WebGL2RenderingContext, g: Geo): Loaded {
  const lo: V3 = [1e9, 1e9, 1e9];
  const hi: V3 = [-1e9, -1e9, -1e9];
  for (let k = 0; k < g.v.length; k += 8) {
    for (const i of [0, 1, 2] as const) {
      lo[i] = Math.min(lo[i], g.v[k + i] ?? 0);
      hi[i] = Math.max(hi[i], g.v[k + i] ?? 0);
    }
  }
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(g.v), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(g.i), gl.STATIC_DRAW);
  [3, 3, 2].forEach((size, k) => {
    gl.enableVertexAttribArray(k);
    gl.vertexAttribPointer(k, size, gl.FLOAT, false, 32, k * 12);
  });
  gl.bindVertexArray(null);
  const mid: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  return { vao, n: g.i.length, mid, r: Math.hypot(...sub(hi, mid)) };
}

export interface Frame {
  /** 0 to 6, already eased by the caller. */
  step: number;
  /** Seconds; stands still for people who prefer less motion. */
  time: number;
  pointer: [number, number];
  /** Most pixels to draw (see use-stage.ts). */
  pixels: number;
  /** Where each label sits on the canvas (CSS px) and how visible it is. */
  onLabel: (index: number, x: number, y: number, alpha: number) => void;
}

/** Half the height the sun looks at. */
const SUN_TALL = 5;
/** The sun's camera: straight lines from the light, `half` wide around a point. */
function sunView(at: V3, half: number): Mat {
  const z = norm([0.45, 0.8, 0.6]);
  const x = norm(cross([0, 1, 0], z));
  const y = cross(z, x);
  const s: V3 = [1 / half, 1 / SUN_TALL, -1 / (half + 6)];
  const axes = [x, y, z];
  const o = new Float32Array(16);
  axes.forEach((a, r) => {
    const k = s[r] ?? 0;
    for (const c of [0, 1, 2]) {
      o[c * 4 + r] = (a[c] ?? 0) * k;
    }
    o[12 + r] = -dot(a, at) * k;
  });
  o[15] = 1;
  return o;
}

/** Starts a story on a canvas; null when WebGL2 is not available. */
export function createProcess(canvas: HTMLCanvasElement, background: string, story: Story) {
  const SHOTS = story.shots;
  const LAST_STATION = SHOTS.length - 1;
  const ctx = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" });
  if (!ctx) {
    return null;
  }
  const gl = ctx;
  const bg = hex(background);
  const parts: Part[] = [];
  const emitters: Emitter[] = [];

  const upload = (g: Geo) => uploadMesh(gl, g);
  const add: Kit["add"] = (g, kind, color, m = move(0, 0, 0), more = {}) => {
    parts.push({ mesh: upload(g), kind, color, m, ...more });
  };

  /** A vessel wall, cut open towards the viewer. */
  const wall: Kit["wall"] = (x, p, color, th = 0.05) => {
    const inner = inset(p, th);
    const at = move(x, 0, 0);
    add(lathe(p, CUT, END), "metal", color, at);
    add(lathe(inner, CUT, END, new Geo(), -1), "metal", [color[0] * 0.86, color[1] * 0.84, color[2] * 0.8], at);
    add(caps(p, inner), "matte", EDGE, at);
  };
  /** What is inside, cut on the same planes, up to a moving level. */
  const content: Kit["content"] = (x, p, kind, color, level, a = 0.3) => {
    const g = lathe(p, CUT, END);
    caps(p, p.map((q): P2 => [0, q[1]]), g);
    add(g, kind, color, move(x, 0, 0), { clip: level, a });
  };
  /** The liquid's surface. */
  const surface: Kit["surface"] = (x, r, kind, color, level) =>
    add(lathe([[r, 0], [0, 0]], CUT, END), kind, color, (s) => move(x, level(s) - 0.002, 0), { a: 0.3 });
  const legs: Kit["legs"] = (x, r, h) => {
    for (const a of [0.7, 2.44, 3.84, 5.58]) {
      add(cylinder(0.05, h), "metal", STEEL, move(x + Math.sin(a) * r, 0, Math.cos(a) * r));
      add(cylinder(0.09, 0.04), "metal", STEEL, move(x + Math.sin(a) * r, 0, Math.cos(a) * r));
    }
  };
  /** A sight-glass pipe; the liquid runs along it as you scroll. */
  const line: Kit["line"] = (points, color, station) => {
    add(pipe(points, 0.062), "flow", color, undefined, { a: (s) => s.flow(station) });
    add(pipe(points, 0.095), "glass", STEEL);
    for (const [p, q] of [
      [points[0], points[1]],
      [points.at(-1), points.at(-2)],
    ] as [V3, V3][]) {
      const d = norm(sub(q, p));
      const e: V3 = [p[0] + d[0] * 0.12, p[1] + d[1] * 0.12, p[2] + d[2] * 0.12];
      add(pipe([p, e], 0.14), "metal", STEEL);
    }
  };

  story.build({ add, wall, content, surface, legs, line, parts, emitters });

  /* Floor with a soft shadow under each machine; past it there is only the background */
  const floor = new Geo();
  const [left, right] = [Math.min(...story.shadows.map((q) => q[0] ?? 0)) - 5, Math.max(...story.shadows.map((q) => q[0] ?? 0)) + 4];
  floor.quad(floor.vert([left, 0, 3.6], [0, 1, 0]), floor.vert([right, 0, 3.6], [0, 1, 0]), floor.vert([right, 0, -6], [0, 1, 0]), floor.vert([left, 0, -6], [0, 1, 0]));
  const shadows = new Float32Array(
    // The shader takes nine shadows
    Array.from({ length: 9 }, (_, n) => story.shadows[n] ?? [0, 0, 0.01, 0]).flat()
  );
  // Same materials together, then the floor, then glass over everything it lets through
  parts.sort((a, b) => Number(CLEAR.has(a.kind)) - Number(CLEAR.has(b.kind)) || KIND[a.kind] - KIND[b.kind]);
  parts.splice(parts.findIndex((p) => CLEAR.has(p.kind)), 0, { mesh: upload(floor), kind: "floor", color: bg, m: move(0, 0, 0) });
  const looks = materials(gl, parts.map((p) => p.kind), 1);
  const shade = program(gl, SUN_VS, SUN_FS);
  const dust = program(gl, PVS, PFS);
  const grain = grainTexture(gl);
  const map = sunMap(gl);

  const seeds = gl.createVertexArray();
  gl.bindVertexArray(seeds);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  let rnd = 7;
  gl.bufferData(
    gl.ARRAY_BUFFER,
    Float32Array.from({ length: 200 * 4 }, () => {
      rnd = (rnd * 16_807) % 2_147_483_647;
      return rnd / 2_147_483_647;
    }),
    gl.STATIC_DRAW
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  let cast: { time: number; step: number; half: number; sun: Mat } = { time: -9, step: -9, half: 1, sun: move(0, 0, 0) };
  function render({ step, time, pointer, pixels, onLabel }: Frame) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!(w && h)) {
      return;
    }
    // Every pixel of the screen, and half as many again on a plain one
    const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 2, Math.sqrt(pixels / (w * h)));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    /* Camera: rests on each station, glides between them */
    const aspect = w / h;
    const wide = aspect > 1;
    const tan = Math.tan(0.26);
    const i = Math.min(SHOTS.length - 2, Math.floor(step));
    const k = smooth(0.22, 0.82, step - i);
    const [a, b] = [SHOTS[i], SHOTS[i + 1]] as [(typeof SHOTS)[0], (typeof SHOTS)[0]];
    const dist = (s: (typeof SHOTS)[0]) => {
      if (!s.w) {
        return wide ? Math.max(s.d, story.span / (2 * tan * aspect)) : 30;
      }
      return wide ? s.d : Math.max(s.d * 1.25, s.w / (2 * tan * aspect));
    };
    const yawOf = (s: (typeof SHOTS)[0]) => (s.w || wide ? s.yaw : -0.95);
    const arc = Math.sin(k * Math.PI);
    const d = mix(dist(a), dist(b), k) + (i > 0 ? arc * 2.2 : 0);
    const yaw = mix(yawOf(a), yawOf(b), k) + pointer[0] * 0.12 + Math.sin(time * 0.25) * 0.03;
    const pitch = mix(a.pitch, b.pitch, k) + pointer[1] * 0.05;
    const t = [0, 1, 2].map((n) => mix(a.t[n] ?? 0, b.t[n] ?? 0, k)) as V3;
    const cam: V3 = [t[0] + d * Math.sin(yaw) * Math.cos(pitch), t[1] + d * Math.sin(pitch), t[2] + d * Math.cos(yaw) * Math.cos(pitch)];
    const z = norm(sub(cam, t));
    const x = norm(cross([0, 1, 0], z));
    const y = cross(z, x);
    const view = new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, cam), -dot(y, cam), -dot(z, cam), 1]);
    // The machine sits right of the text on a wide screen, above it on a phone
    const near = smooth(0.2, 0.85, step);
    const reach = wide ? Math.min(1, d / 9.5) : 0.85;
    const sx = wide ? near * 0.36 : 0;
    const sy = wide ? mix(-0.36, 0, near) : mix(-0.25, 0.3, near);
    const proj = new Float32Array([1 / (tan * aspect), 0, 0, 0, 0, 1 / tan, 0, 0, -sx, -sy, -(120 + 0.5) / (120 - 0.5), -1, 0, 0, (-2 * 120 * 0.5) / (120 - 0.5), 0]);
    const vp = mul(proj, view);

    /* In the opening shot the line runs full; it refills station by station */
    const whole = 1 - smooth(0.15, 0.7, step);
    const state: State = {
      t: time,
      step,
      whole,
      fill: (n) => Math.max(whole, smooth(n - 0.45, n === LAST_STATION ? n - 0.04 : n + 0.25, step)),
      flow: (n) => Math.max(whole, smooth(n - 0.85, n - 0.3, step)) * 1.001,
    };

    /* What stands in the fog is not drawn at all */
    const far = near > 0.995 ? reach * 4 : 1e9;
    const shown = parts.flatMap((p) => {
      const m = typeof p.m === "function" ? p.m(state) : p.m;
      const [mx, my, mz] = p.mesh.mid;
      const at = (m[0] ?? 0) * mx + (m[4] ?? 0) * my + (m[8] ?? 0) * mz + (m[12] ?? 0);
      const big = Math.max(Math.hypot(m[0] ?? 0, m[1] ?? 0, m[2] ?? 0), Math.hypot(m[4] ?? 0, m[5] ?? 0, m[6] ?? 0));
      if (big < 0.001 || Math.abs(at - t[0]) - p.mesh.r * big > far) {
        return [];
      }
      return [{ p, m, clip: p.clip ? p.clip(state) : 99, a: typeof p.a === "function" ? p.a(state) : (p.a ?? 0) }];
    });

    /* The sun's own picture, for the shadows */
    const half = mix(story.span / 2 + 4, Math.max(5, reach * 5), near);
    gl.enable(gl.DEPTH_TEST);
    // Shadows move slowly: a new one now and then is enough
    if (Math.abs(time - cast.time) > 0.07 || Math.abs(step - cast.step) > 0.06) {
      cast = { time, step, half, sun: sunView([t[0], 1.6, -0.6], half) };
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, map.target);
      gl.viewport(0, 0, ...SUN_MAP);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(shade.p);
      gl.uniformMatrix4fv(shade.u("uSun"), false, cast.sun);
      for (const { p, m, clip, a } of shown) {
        if (!CLEAR.has(p.kind) && p.kind !== "floor") {
          gl.uniformMatrix4fv(shade.u("uM"), false, m);
          gl.uniform1f(shade.u("uClip"), clip);
          gl.uniform1f(shade.u("uA"), p.kind === "flow" ? a : 99);
          gl.bindVertexArray(p.mesh.vao);
          gl.drawElements(gl.TRIANGLES, p.mesh.n, gl.UNSIGNED_INT, 0);
        }
      }
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(...bg, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, map.tex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, grain);
    let now: Kind | undefined;
    for (const { p, m, clip, a } of shown) {
      const { p: prog, u } = looks.get(p.kind) as Program;
      if (p.kind !== now) {
        now = p.kind;
        gl.depthMask(!CLEAR.has(now));
        gl.useProgram(prog);
        gl.uniformMatrix4fv(u("uVP"), false, vp);
        gl.uniformMatrix4fv(u("uSun"), false, cast.sun);
        gl.uniform2f(u("uSoft"), Math.max(1.1 / SUN_MAP[0], 0.011 / cast.half), Math.max(1.1 / SUN_MAP[1], 0.011 / SUN_TALL));
        gl.uniform1i(u("uTex"), 0);
        gl.uniform1i(u("uMap"), 1);
        gl.uniform3fv(u("uCam"), cam);
        gl.uniform3fv(u("uBg"), bg);
        gl.uniform1f(u("uT"), time);
        gl.uniform1f(u("uFocus"), t[0]);
        gl.uniform1f(u("uFog"), near);
        gl.uniform2f(u("uReach"), reach * 2.1, reach * 4);
        gl.uniform4fv(u("uShadow"), shadows);
      }
      gl.uniformMatrix4fv(u("uM"), false, m);
      gl.uniform3fv(u("uColor"), p.color);
      gl.uniform1f(u("uClip"), clip);
      gl.uniform1f(u("uA"), a);
      gl.bindVertexArray(p.mesh.vao);
      gl.drawElements(gl.TRIANGLES, p.mesh.n, gl.UNSIGNED_INT, 0);
    }
    gl.depthMask(false);

    gl.useProgram(dust.p);
    gl.bindVertexArray(seeds);
    gl.uniform1i(dust.u("uTex"), 0);
    gl.uniformMatrix4fv(dust.u("uVP"), false, vp);
    gl.uniform1f(dust.u("uT"), time + 20);
    gl.uniform1f(dust.u("uPx"), canvas.height / (2 * tan));
    for (const e of emitters) {
      const alpha = e.alpha * (e.on ? e.on(state) : 1) * (1 - near * smooth(reach * 2.1, reach * 4, Math.abs(e.from[0] - t[0])));
      if (alpha < 0.01) {
        continue;
      }
      gl.uniform3fv(dust.u("uFrom"), e.from);
      gl.uniform3fv(dust.u("uTo"), e.to);
      gl.uniform3fv(dust.u("uSpread"), e.spread);
      gl.uniform3fv(dust.u("uColor"), e.color);
      gl.uniform1f(dust.u("uRate"), e.rate);
      gl.uniform1f(dust.u("uSize"), e.size);
      gl.uniform1f(dust.u("uAlpha"), alpha);
      gl.uniform1i(dust.u("uMode"), e.mode);
      gl.drawArrays(gl.POINTS, 0, e.count);
    }
    gl.depthMask(true);
    gl.bindVertexArray(null);

    story.labels.forEach((l, n) => {
      const [px, py, pz] = l.at;
      const c = [0, 1, 3].map((r) => (vp[r] ?? 0) * px + (vp[4 + r] ?? 0) * py + (vp[8 + r] ?? 0) * pz + (vp[12 + r] ?? 0)) as V3;
      onLabel(n, ((c[0] / c[2]) * 0.5 + 0.5) * w, (0.5 - (c[1] / c[2]) * 0.5) * h, 1 - smooth(0.12, 0.3, Math.abs(step - l.step)));
    });
  }

  return {
    render,
    destroy: () => {
      // The context itself is freed with its canvas
      for (const p of [...looks.values(), dust, shade]) {
        gl.deleteProgram(p.p);
      }
      gl.deleteTexture(grain);
      gl.deleteTexture(map.tex);
      gl.deleteFramebuffer(map.target);
      for (const p of parts) {
        gl.deleteVertexArray(p.mesh.vao);
      }
    },
  };
}

/* -------------------------------- the brewery ------------------------------ */

const LABELS: Label[] = [
  { step: 1, at: [0.95, 3.2, 0], text: "Malt hopper" },
  { step: 1, at: [0.52, 1.8, 0.42], text: "Crushing rollers" },
  { step: 2, at: [5.04, 2.4, 0.05], text: "Paddle mixer" },
  { step: 2, at: [6.22, 1.75, 0], text: "Steam jacket" },
  { step: 3, at: [10.73, 1.24, 0.53], text: "Grain bed" },
  { step: 3, at: [10.8, 0.97, 1.05], text: "False bottom" },
  { step: 4, at: [15.15, 2.35, 0.5], text: "Hops go in" },
  { step: 4, at: [15.7, 1, 0.5], text: "Heating coil" },
  { step: 5, at: [21.5, 2.6, 0.37], text: "CO₂ rising" },
  { step: 5, at: [21.2, 1.05, 0.16], text: "Yeast" },
  { step: 6, at: [25.4, 2.05, 0.35], text: "Fresh foam" },
];

function brewery({ add, wall, content, surface, legs, line, parts, emitters }: Kit) {
  /* 1. Mill */
  wall(0, [[0.24, 2.3], [0.92, 3.05], [0.98, 3.3]], STEEL, 0.04);
  const hopper = (s: State) => 3.12 - 0.35 * s.fill(2);
  content(0, [[0.2, 2.31], [0.87, 3.05], [0.92, 3.28]], "mash", MALT, hopper);
  add(lathe([[0.8, 0], [0, 0.1]], CUT, END), "mash", MALT, (s) => {
    // Always as wide as the funnel is at that height
    const y = hopper(s) - 0.02;
    const m = move(0, y, 0);
    m[0] = (0.2 + (y - 2.31) * 0.905) / 0.8;
    m[10] = m[0];
    return m;
  });
  add(box(1.5, 0.95, 0.05), "metal", INNER, move(0, 1.82, -0.42));
  add(box(0.06, 0.95, 0.9), "metal", STEEL, move(-0.75, 1.82, 0));
  add(box(0.06, 0.95, 0.9), "metal", STEEL, move(0.75, 1.82, 0));
  add(box(0.62, 0.06, 0.9), "metal", STEEL, move(-0.47, 2.3, 0));
  add(box(0.62, 0.06, 0.9), "metal", STEEL, move(0.47, 2.3, 0));
  for (const s of [-1, 1]) {
    const spin = (st: State) => mul(mul(move(s * 0.3, 1.86, -0.36), turn("z", -s * st.t * 1.6)), turn("x", Math.PI / 2));
    add(cylinder(0.27, 0.74), "grooved", STEEL, spin);
    add(cylinder(0.07, 0.8), "metal", COPPER, spin);
    add(box(0.3, 0.03, 0.02), "matte", EDGE, (st) => mul(mul(move(s * 0.3, 1.86, 0.385), turn("z", -s * st.t * 1.6)), move(0.1, 0, 0)));
  }
  wall(0, [[0.72, 0.32], [0.74, 0.5], [0.74, 1.3]], STEEL, 0.04);
  content(0, [[0.69, 0.33], [0.69, 0.75], [0.3, 1.02], [0.02, 1.12]], "mash", hex("#dcb778"));
  add(cylinder(0.76, 0.05), "metal", STEEL, move(0, 0.28, 0));
  legs(0, 0.62, 0.3);
  for (const x of [-0.7, 0.7]) {
    add(box(0.07, 1.35, 0.07), "metal", STEEL, move(x, 0.7, -0.4));
  }
  emitters.push(
    { mode: 2, from: [0, 2.35, 0.1], to: [0, 1.9, 0.1], spread: [0.1, 0.05, 0.25], color: MALT, size: 0.055, rate: 1.1, alpha: 1, count: 70 },
    { mode: 2, from: [0, 1.75, 0.1], to: [0, 1.05, 0.1], spread: [0.14, 0.05, 0.25], color: hex("#e2c088"), size: 0.03, rate: 1.2, alpha: 1, count: 160 }
  );

  /* 2. Mash tun */
  line([[0.72, 0.5, 0], [2.3, 0.5, 0], [2.3, 3.6, 0], [4.5, 3.6, 0], [4.5, 2.92, 0]], hex("#dcb778"), 2);
  const mash = round([[0.1, 0.5], [0.7, 0.56], [1.02, 0.72], [1.15, 0.95], [1.15, 2.45], [1.05, 2.7], [0.72, 2.92], [0.22, 3.04]]);
  wall(5, mash, STEEL);
  const mashLevel = (s: State) => mix(0.75, 2.05, s.fill(2));
  content(5, round([[0.1, 0.56], [0.68, 0.62], [0.98, 0.77], [1.09, 0.97], [1.09, 2.4]]), "mash", MASH, mashLevel);
  surface(5, 1.09, "mash", MASH, mashLevel);
  const jacket: P2[] = [[1.16, 1.02], [1.24, 1.07], [1.24, 1.85], [1.16, 1.9]];
  wall(5, jacket, COPPER, 0.02);
  const stir = (s: State) => mul(move(5, 0, 0), turn("y", s.t * 0.9));
  add(cylinder(0.045, 2.6), "metal", STEEL, move(5, 0.7, 0));
  for (const [y, a] of [
    [0.98, 0],
    [1.5, 1.57],
  ] as P2[]) {
    add(box(1.9, 0.17, 0.035), "metal", STEEL, (s) => mul(mul(stir(s), mul(move(0, y, 0), turn("y", a))), turn("x", 0.5)));
  }
  add(cylinder(0.26, 0.12), "metal", STEEL, move(5, 3.02, 0));
  add(cylinder(0.17, 0.5), "metal", COPPER, move(5, 3.14, 0));
  add(cylinder(0.19, 0.06), "metal", STEEL, move(5, 3.64, 0));
  legs(5, 0.88, 0.75);
  emitters.push({ mode: 1, from: [5, 2.1, 0.2], to: [5, 3, 0.4], spread: [0.6, 0.1, 0.3], color: [1, 1, 1], size: 0.34, rate: 0.22, alpha: 0.32, count: 26, on: (s) => s.fill(2) });

  /* 3. Lauter tun */
  line([[5.3, 0.42, 0], [7.4, 0.42, 0], [7.4, 3.2, 0], [9.4, 3.2, 0], [9.4, 2.5, 0]], MASH, 3);
  wall(10, round([[0.1, 0.5], [1.28, 0.55], [1.4, 0.7], [1.4, 2], [1.28, 2.25], [0.8, 2.5], [0.22, 2.62]]), STEEL);
  const under = (s: State) => mix(0.58, 0.9, s.fill(3));
  content(10, round([[0.05, 0.57], [1.24, 0.61], [1.34, 0.74], [1.34, 0.92]]), "beer", WORT, under, 0.05);
  surface(10, 1.34, "beer", WORT, under);
  add(lathe([[1.36, 0], [0, 0]]), "mesh", STEEL, move(10, 0.96, 0));
  add(pipe(ring(1.35, 0.95), 0.025, true), "metal", COPPER, move(10, 0, 0));
  const bed = (s: State) => mix(1, 1.46, s.fill(3));
  content(10, [[1.34, 0.98], [1.34, 1.5]], "mash", hex("#b98c50"), bed);
  surface(10, 1.34, "mash", hex("#b98c50"), bed);
  const top = (s: State) => mix(1, 1.72, s.fill(3));
  content(10, [[1.335, 1.47], [1.335, 1.8]], "beer", hex("#d99a3d"), top, 0.05);
  surface(10, 1.335, "beer", hex("#d99a3d"), top);
  const rake = (s: State) => mul(move(10, 0, 0), turn("y", s.t * 0.45));
  add(cylinder(0.045, 1.75), "metal", STEEL, move(10, 1, 0));
  add(box(2.5, 0.07, 0.07), "metal", STEEL, (s) => mul(rake(s), move(0, 1.95, 0)));
  for (const x of [-1.15, -0.85, -0.55, 0.4, 0.7, 1]) {
    add(box(0.035, 0.85, 0.05), "metal", STEEL, (s) => mul(rake(s), move(x, 1.53, 0)));
  }
  add(cylinder(0.24, 0.1), "metal", STEEL, move(10, 2.6, 0));
  add(cylinder(0.15, 0.36), "metal", COPPER, move(10, 2.7, 0));
  legs(10, 1.1, 0.7);
  emitters.push({ mode: 0, from: [10, 0.94, 0.4], to: [10, 0.7, 0.4], spread: [0.55, 0.02, 0.3], color: WORT, size: 0.04, rate: 0.9, alpha: 1, count: 110, on: (s) => s.fill(3) });

  /* 4. Kettle */
  line([[10.3, 0.42, 0], [12.5, 0.42, 0], [12.5, 3.35, 0], [14.3, 3.35, 0], [14.3, 2.6, 0]], WORT, 4);
  wall(15, round([[0.1, 0.5], [0.75, 0.56], [1.12, 0.74], [1.25, 1], [1.25, 2.2], [1.14, 2.48], [0.8, 2.76], [0.4, 2.98], [0.24, 3.2], [0.22, 4.1]]), COPPER);
  const boil = (s: State) => mix(0.75, 1.9, s.fill(4)) + Math.sin(s.t * 5) * 0.008;
  content(15, round([[0.1, 0.56], [0.73, 0.62], [1.08, 0.79], [1.19, 1.02], [1.19, 2.2]]), "beer", WORT, boil, 1.1);
  surface(15, 1.19, "foam", hex("#e8c386"), boil);
  for (const [r, y] of [
    [0.85, 0.98],
    [0.62, 1.02],
    [0.38, 1.06],
  ] as P2[]) {
    add(pipe(ring(r, y), 0.045, true), "matte", hex("#e2703a"), move(15, 0, 0));
  }
  add(pipe(ring(0.27, 4.1), 0.035, true), "metal", COPPER, move(15, 0, 0));
  add(pipe(ring(1.27, 2.2, CUT, END), 0.03), "metal", STEEL, move(15, 0, 0));
  legs(15, 0.95, 0.75);
  // Whole hops: some falling in, some already floating
  const cone = hopCone();
  for (let k = 0; k < 9; k++) {
    add(cone, "hop", HOP, (s) => {
      const f = (k * 0.618 + s.t * 0.2) % 1;
      const y = mix(3.15, boil(s) + 0.02, f * f);
      const big = 0.23 * s.fill(4) * smooth(0, 0.12, f) * smooth(1, 0.93, f);
      const out = 0.35 + 0.65 * f;
      return size(mul(mul(move(15 + Math.sin(k * 2.4) * 0.5 * out, y, 0.05 - (0.3 + Math.cos(k * 2.4) * 0.22) * out), turn("z", k + s.t * (0.5 + (k % 3) * 0.3))), turn("x", k * 1.7 + s.t * 0.6)), big);
    });
    if (k < 7) {
      add(cone, "hop", HOP, (s) => {
        // Only where there is beer: not in the slice taken out
        const a = Math.PI + Math.sin(k * 2.3 + s.t * 0.04) * (Math.PI - CUT - 0.25);
        const r = 0.3 + (k % 4) * 0.21;
        return size(mul(mul(move(15 + Math.sin(a) * r, boil(s) + 0.02 + Math.sin(s.t * 1.6 + k * 2) * 0.015, Math.cos(a) * r), turn("y", k * 1.3 + s.t * 0.1)), turn("z", 1.35)), 0.22 * s.fill(4));
      });
    }
  }
  emitters.push(
    { mode: 1, from: [15, 1.95, 0.3], to: [15, 2.9, 0.3], spread: [0.7, 0.1, 0.4], color: [1, 1, 1], size: 0.44, rate: 0.35, alpha: 0.4, count: 22, on: (s) => s.fill(4) },
    { mode: 1, from: [15, 4.1, 0], to: [15.3, 5.5, 0], spread: [0.22, 0.1, 0.2], color: [1, 1, 1], size: 0.6, rate: 0.25, alpha: 0.55, count: 28, on: (s) => s.fill(4) }
  );

  /* Chiller, on the way to 5 */
  line([[15.3, 0.42, 0], [17.35, 0.42, 0], [17.35, 0.85, 0], [17.7, 0.85, 0]], WORT, 4.55);
  for (let k = 0; k < 11; k++) {
    add(box(0.045, 0.95, 0.62), "metal", k % 2 ? hex("#b9cdd2") : STEEL, move(17.8 + k * 0.065, 0.95, 0));
  }
  for (const x of [17.73, 18.53]) {
    add(box(0.07, 1.15, 0.78), "metal", STEEL, move(x, 0.95, 0));
    add(box(0.07, 0.42, 0.6), "metal", STEEL, move(x, 0.2, 0));
  }

  /* 5. Fermenter */
  line([[18.56, 0.85, 0], [19.25, 0.85, 0], [19.25, 4.5, 0], [20.6, 4.5, 0], [20.6, 3.95, 0]], hex("#dd9527"), 5);
  wall(21, round([[0.12, 0.72], [0.9, 1.68], [1, 1.9], [1, 3.55], [0.88, 3.8], [0.5, 3.98], [0.16, 4.04]]), STEEL);
  const ferm = (s: State) => mix(1.2, 3.3, s.fill(5));
  content(21, round([[0.42, 1.18], [0.83, 1.69], [0.94, 1.92], [0.94, 3.5]]), "beer", BEER, ferm, 0.55);
  content(21, [[0.07, 0.76], [0.42, 1.18], [0, 1.2]], "foam", hex("#ecd9ae"));
  content(21, [[0.935, 0], [0.935, 0.12], [0.6, 0.17], [0, 0.18]], "foam", FOAM);
  const krausen = parts.at(-1);
  if (krausen) {
    krausen.m = (s) => move(21, ferm(s) - 0.01, 0);
  }
  for (const y of [2.05, 2.85]) {
    wall(21, [[1.01, y], [1.07, y + 0.04], [1.07, y + 0.56], [1.01, y + 0.6]], hex("#b9cdd2"), 0.02);
  }
  add(cylinder(0.12, 0.2), "metal", STEEL, move(21, 0.52, 0));
  add(cylinder(0.18, 0.08), "metal", STEEL, move(21, 4.02, 0));
  legs(21, 0.84, 1.75);

  /* 6. Tap */
  line([[21.12, 0.6, 0], [23.98, 0.6, 0]], BEER, 6);
  add(box(2.5, 0.08, 1.25), "matte", hex("#8f6b50"), move(25.1, 1.1, 0));
  add(box(2.3, 1.06, 1.05), "matte", WOOD, move(25.1, 0.53, 0));
  for (let k = 0; k < 7; k++) {
    add(box(0.02, 1, 0.01), "matte", EDGE, move(24.2 + k * 0.3, 0.53, 0.53));
  }
  add(cylinder(0.11, 1.75), "metal", COPPER, move(25.1, 1.14, -0.35));
  add(cylinder(0.17, 0.06), "metal", COPPER, move(25.1, 1.14, -0.35));
  add(cylinder(0.14, 0.12), "metal", COPPER, move(25.1, 2.87, -0.35));
  add(pipe([[25.1, 2.62, -0.35], [25.1, 2.62, 0.1], [25.1, 2.36, 0.12]], 0.05), "metal", STEEL);
  add(lathe(round([[0, 0], [0.035, 0], [0.05, 0.08], [0.085, 0.3], [0.08, 0.44], [0.04, 0.48], [0, 0.48]], 3)), "matte", EDGE, mul(move(25.1, 2.68, 0.02), turn("x", 0.15)));
  add(cylinder(0.5, 0.025), "metal", STEEL, move(25.1, 1.14, 0.12));
  const pint: P2[] = [[0.29, 0], [0.31, 0.06], [0.41, 0.98]];
  const poured = (s: State) => mix(1.2, 1.94, s.fill(6));
  add(lathe([[0, 0.04], [0.285, 0.04], [0.383, 0.95]]), "pint", BEER, move(25.1, 1.165, 0.12), { clip: poured, a: 0.5 });
  add(lathe(round([[1, -0.12], [1.015, -0.05], [1.015, 0.05], [0.95, 0.14], [0.6, 0.21], [0, 0.22]], 3)), "foam", FOAM, (s) => {
    const y = poured(s);
    const r = 0.285 + ((y - 1.205) / 0.91) * 0.098;
    const m = move(25.1, y, 0.12);
    m[0] = r;
    m[10] = r;
    m[5] = s.fill(6) * 0.95 + 0.01;
    return m;
  });
  add(cylinder(0.018, 1.17), "beer", BEER, (s) => {
    const m = move(25.1, 1.2, 0.12);
    const on = s.fill(6) > 0.03 && s.fill(6) < 0.97 ? 1 : 0;
    m[0] = on;
    m[10] = on;
    return m;
  }, { a: 0.1 });
  add(lathe(pint), "tumbler", STEEL, move(25.1, 1.165, 0.12));
  add(pipe(ring(0.41, 0.98), 0.012, true), "glass", STEEL, move(25.1, 1.165, 0.12));
}

export const BREWERY: Story = {
  shots: [
    { t: [12.7, 1.2, 0], d: 31, yaw: -0.16, pitch: 0.13, w: 0 },
    { t: [0, 1.75, 0], d: 9.4, yaw: 0.3, pitch: 0.16, w: 3 },
    { t: [5, 1.8, 0], d: 9.6, yaw: -0.22, pitch: 0.24, w: 3.4 },
    { t: [10, 1.5, 0], d: 9.2, yaw: 0.2, pitch: 0.3, w: 3.7 },
    { t: [15, 2.1, 0], d: 11, yaw: -0.24, pitch: 0.18, w: 3.6 },
    { t: [21, 2.2, 0], d: 11, yaw: 0.22, pitch: 0.12, w: 3.2 },
    { t: [25.1, 1.85, 0], d: 6.4, yaw: -0.3, pitch: 0.12, w: 2.4 },
  ],
  labels: LABELS,
  shadows: [[0, 0, 0.95, 1], [5, 0, 1.3, 1], [10, 0, 1.55, 1], [15, 0, 1.4, 1], [18.1, 0, 0.65, 0.8], [21, 0, 1.15, 1], [25.1, 0, 1.35, 1], [2.3, 0, 0.3, 0.4], [12.5, 0, 0.3, 0.4]],
  span: 28,
  build: brewery,
};

/* -------------------------------- the opening ------------------------------ */

/** A hop cone: rows of pointed petals around an egg shape. */
export function hopCone() {
  const g = new Geo();
  const rows = 9;
  for (let r = 0; r < rows; r++) {
    const k = r / (rows - 1);
    const y = mix(0.42, -0.36, k);
    const rad = 0.06 + 0.27 * Math.sin(Math.PI * (0.16 + 0.74 * k)) ** 0.9;
    const count = r === 0 || r === rows - 1 ? 5 : 7;
    for (let j = 0; j < count; j++) {
      const a = ((j + (r % 2) * 0.5) / count) * Math.PI * 2;
      const wide = (Math.PI / count) * 1.35;
      const strip: [number, number][] = [];
      for (let q = 0; q <= 6; q++) {
        const t = q / 6;
        // Down the cone, swelling out and closing at the tip
        const w = wide * Math.sqrt(Math.max(0, 1 - t ** 2.4)) * (0.75 + 0.25 * t);
        const out = rad * (0.72 + 0.42 * Math.sin(t * Math.PI * 0.62)) + 0.012;
        const h = y - t * 0.24;
        const at = (side: number) => {
          const b = a + side * w;
          const lift = out - Math.abs(side) * 0.05;
          const n = norm([Math.sin(b), 0.35 + t * 0.3, Math.cos(b)]);
          return g.vert([Math.sin(b) * lift, h, Math.cos(b) * lift], n, side, t);
        };
        strip.push([at(-1), at(0)], [at(0), at(1)]);
      }
      for (let q = 0; q < 6; q++) {
        for (const o of [0, 1]) {
          const u = strip[q * 2 + o] as [number, number];
          const d = strip[q * 2 + 2 + o] as [number, number];
          g.quad(u[0], u[1], d[1], d[0]);
        }
      }
    }
  }
  return g;
}

export interface OpeningFrame {
  time: number;
  pointer: [number, number];
  pixels: number;
  /** 0 at the top of the page, 1 when the opening has scrolled away. */
  scroll: number;
}

export const PAPER = hex("#f4efe2");
export const INK = hex("#141413");

/** Hops around the logo: side, height, depth, size, turn. */
const HOPS = [
  [-1.02, 1.26, 0.2, 0.32, 0.5],
  [1.04, 1.2, 0.2, 0.34, -0.6],
  [-1.42, 0.42, 0.1, 0.36, -0.35],
  [1.4, 0.46, 0.1, 0.34, 0.4],
  [-2.65, 0.55, -0.2, 0.3, 0.6],
  [2.45, 0.58, -0.2, 0.32, -0.5],
  [-1.3, 2.72, -0.2, 0.28, 0.7],
  [2.3, 2.76, -0.2, 0.32, -0.4],
  [-2.75, 2.76, -0.2, 0.3, -0.5],
] as const;

export interface Drawer {
  upload: (g: Geo) => Loaded;
  draw: (m: Loaded, kind: Kind, color: V3, at: Mat, a?: number) => void;
}
/** What floats in an opening. */
export interface Opening {
  /** Places of the big things: side, height, depth, size, turn. */
  places: readonly (readonly [number, number, number, number, number])[];
  /** Draws big thing n at a place. */
  big: (d: Drawer) => (n: number, at: Mat) => void;
  small: () => Geo;
  smalls: number;
  /** Heights of the canvas where the middle sits: wide screens, phones. */
  frame: [[number, number], [number, number]];
  /** Something of its own in the very middle. */
  middle?: (gl: WebGL2RenderingContext) => { draw: (f: { vp: Mat; cam: V3; time: number; burst: number; pointer: [number, number]; wide: boolean; scroll: number }) => void; destroy: () => void };
}

const HOPS_AND_MALT: Opening = {
  places: HOPS,
  big: ({ upload, draw }) => {
    const hop = upload(hopCone());
    const stem = upload(pipe([[0, 0.4, 0], [0.02, 0.55, 0], [0.09, 0.68, 0.02]], 0.022));
    return (_, at) => {
      draw(hop, "leaf", PAPER, at);
      draw(stem, "matte", INK, at);
    };
  },
  small: () => lathe(round([[0, -0.17], [0.045, -0.13], [0.072, 0], [0.05, 0.12], [0.008, 0.2]], 3)),
  smalls: 8,
  frame: [[0.24, 0.95], [0.37, 0.84]],
};

/** The opening: hops and malt (or a bar's own things) floating around the logo. */
export function createOpening(canvas: HTMLCanvasElement, look: Opening = HOPS_AND_MALT) {
  const ctx = canvas.getContext("webgl2", { antialias: true, alpha: true, powerPreference: "high-performance" });
  if (!ctx) {
    return null;
  }
  const gl = ctx;
  const looks = materials(gl, ["matte", "grain", "leaf"], 0);

  // The logo in the page is 2.45 high here, standing on y = 0
  const tall = 2.45;

  const meshes: Loaded[] = [];
  const upload = (g: Geo) => {
    const m = uploadMesh(gl, g);
    meshes.push(m);
    return m;
  };
  const draw: Drawer["draw"] = (m, kind, color, at, a = 0) => {
    const look3 = looks.get(kind);
    if (!look3) {
      return;
    }
    gl.useProgram(look3.p);
    gl.uniformMatrix4fv(look3.u("uM"), false, at);
    gl.uniform3fv(look3.u("uColor"), color);
    gl.uniform1f(look3.u("uClip"), 99);
    gl.uniform1f(look3.u("uA"), a);
    gl.bindVertexArray(m.vao);
    gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0);
  };
  const big = look.big({ upload, draw });
  const middle = look.middle?.(gl);
  const small = upload(look.small());
  const malts = Array.from({ length: look.smalls }, (_, k) => {
    const a = k * 2.399;
    const r = 0.9 + ((k * 7) % 11) / 5.5;
    const side = Math.cos(a) * r * 1.15;
    // None of them crosses in front of the logo
    return [side + Math.sign(side) * Math.max(0, 1 - Math.abs(side)), 0.1 + ((k * 5) % 8) / 2.9, Math.sin(a) * 0.6, 0.32 + ((k * 3) % 5) / 40, a] as const;
  });

  function render({ time, pointer, pixels, scroll }: OpeningFrame) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!(w && h)) {
      return;
    }
    // Twice the screen, so the thin ink lines stay clean
    const dpr = Math.min(2, Math.sqrt(pixels / (w * h)));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // The logo stands between these heights of the canvas
    const wide = w > h;
    const [from, to] = look.frame[wide ? 0 : 1];
    const tan = Math.tan(0.22);
    const d = tall / (2 * tan * (to - from));
    const pitch = 0.05 + pointer[1] * 0.06 + scroll * 0.3;
    const yaw = pointer[0] * 0.12;
    const t: V3 = [0, tall / 2, 0];
    const cam: V3 = [d * Math.sin(yaw) * Math.cos(pitch), t[1] + d * Math.sin(pitch), d * Math.cos(yaw) * Math.cos(pitch)];
    const z = norm(sub(cam, t));
    const x = norm(cross([0, 1, 0], z));
    const y = cross(z, x);
    const view = new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, cam), -dot(y, cam), -dot(z, cam), 1]);
    const sy = 1 - (from + to) - scroll * 0.25;
    const proj = new Float32Array([h / (tan * w), 0, 0, 0, 0, 1 / tan, 0, 0, 0, -sy, -60.5 / 59.5, -1, 0, 0, -60 / 59.5, 0]);
    const vp = mul(proj, view);

    const burst = 1 - (1 - smooth(0.1, 2, time)) ** 2;
    const spread = burst * (wide ? 1 : 0.8) * (1 + scroll * 1.6);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    middle?.draw({ vp, cam, time, burst, pointer, wide, scroll });
    for (const { p, u } of looks.values()) {
      gl.useProgram(p);
      gl.uniformMatrix4fv(u("uVP"), false, vp);
      gl.uniform3fv(u("uCam"), cam);
      gl.uniform1f(u("uT"), time);
      gl.uniform1f(u("uFog"), 0);
      gl.uniform2f(u("uReach"), 90, 99);
    }
    const float = (p: readonly [number, number, number, number, number], n: number) => {
      const bob = Math.sin(time * 0.7 + n * 1.7) * 0.06;
      return mul(
        mul(move(p[0] * spread, mix(1.2, p[1] * (wide ? 1 : 0.88), burst) + bob, p[2] * spread + 0.02), turn("z", p[4] + Math.sin(time * 0.4 + n) * 0.2)),
        turn("y", time * 0.35 + n * 2)
      );
    };
    if (burst > 0.02) {
      look.places.forEach((p, n) => big(n, size(float(p, n), p[3] * burst)));
      malts.forEach((p, n) => {
        draw(small, "grain", PAPER, size(mul(float(p, n + 29), turn("x", p[4])), p[3] * burst));
      });
    }
    gl.bindVertexArray(null);
  }

  return {
    render,
    destroy: () => {
      for (const { p } of looks.values()) {
        gl.deleteProgram(p);
      }
      middle?.destroy();
      for (const m of meshes) {
        gl.deleteVertexArray(m.vao);
      }
    },
  };
}
