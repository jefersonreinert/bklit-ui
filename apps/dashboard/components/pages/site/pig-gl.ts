/**
 * A pig in the style of an old butcher's chart: one smooth body, engraved
 * with ink lines, its cuts dashed and named, the ribs in colour. It trots
 * on the spot, looks at the mouse and leaves when the page scrolls.
 */

import { clamp, hex, INK, type Mat, mix, move, mul, norm, PAPER, pipe, program, size, smooth, turn, uploadMesh, Geo, type V3 } from "./brewery-gl";

/* ----------------------------------- body ---------------------------------- */

/** Smooth union: two shapes melt into each other over k. */
const melt = (a: number, b: number, k: number) => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k);
  return b + (a - b) * h - k * h * (1 - h);
};
/** Much faster than Math.hypot, and this runs a lot. */
const long = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);
const egg = (x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
  const a = long(x / rx, y / ry, z / rz);
  const b = long(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return b < 1e-6 ? -Math.min(rx, ry, rz) : (a * (a - 1)) / b;
};
/** A limb between two points, from radius r to radius s. */
const limb = (x: number, y: number, z: number, a: V3, b: V3, r: number, s: number) => {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz));
  return long(x - a[0] - dx * t, y - a[1] - dy * t, z - a[2] - dz * t) - mix(r, s, t);
};

/** Distance to the pig's skin. It looks towards +x and is the same on both sides. */
function pig(x: number, y: number, side: number) {
  const z = Math.abs(side);
  // Trunk: ham, barrel, shoulder, a round belly
  let d = egg(x + 0.02, y - 0.02, z, 1.02, 0.55, 0.5);
  d = melt(d, egg(x + 0.66, y - 0.04, z, 0.52, 0.55, 0.5), 0.2);
  d = melt(d, egg(x - 0.56, y - 0.02, z, 0.5, 0.54, 0.47), 0.2);
  d = melt(d, egg(x - 0.02, y + 0.2, z, 0.72, 0.46, 0.45), 0.2);
  // Neck, head, cheeks
  d = melt(d, egg(x - 0.98, y - 0.1, z, 0.42, 0.42, 0.37), 0.22);
  d = melt(d, egg(x - 1.22, y - 0.12, z, 0.32, 0.33, 0.3), 0.12);
  d = melt(d, egg(x - 1.18, y + 0.12, z - 0.1, 0.26, 0.22, 0.18), 0.12);
  // Snout with its flat round end
  d = melt(d, limb(x, y, z, [1.4, 0.02, 0], [1.68, -0.06, 0], 0.2, 0.145), 0.12);
  const [sx, sy] = [x - 1.76, y + 0.075];
  const [along, up] = [sx * 0.97 - sy * 0.24, sx * 0.24 + sy * 0.97];
  const [er, ea] = [long(up, z, 0) - 0.14, Math.abs(along) - 0.03];
  d = melt(d, Math.min(Math.max(er, ea), 0) + long(Math.max(er, 0), Math.max(ea, 0), 0) - 0.03, 0.035);
  // Legs: strong at the top, thin above the hoof
  d = melt(d, limb(x, y, z, [0.62, -0.2, 0.24], [0.62, -0.64, 0.25], 0.24, 0.125), 0.14);
  d = melt(d, limb(x, y, z, [0.62, -0.62, 0.25], [0.64, -0.96, 0.25], 0.12, 0.092), 0.05);
  d = melt(d, limb(x, y, z, [-0.68, -0.12, 0.24], [-0.6, -0.55, 0.26], 0.33, 0.15), 0.14);
  d = melt(d, limb(x, y, z, [-0.6, -0.55, 0.26], [-0.76, -0.72, 0.26], 0.14, 0.1), 0.07);
  d = melt(d, limb(x, y, z, [-0.76, -0.72, 0.26], [-0.72, -0.96, 0.26], 0.098, 0.09), 0.05);
  for (const hx of [0.665, -0.695]) {
    d = melt(d, egg(x - hx, y + 1.0, z - 0.255, 0.125, 0.085, 0.105), 0.03);
  }
  // Ears: leaves that lean forward and out
  const [ex, ey, ez] = [x - 1.16, y - 0.52, z - 0.235];
  const lx = ex * 0.8 - ey * 0.6;
  const ly = ex * 0.6 + ey * 0.8;
  const lz = ez - ly * 0.35 + lx * lx * 0.9;
  const narrow = 0.17 * (1 - 0.75 * clamp((ly + 0.05) / 0.36));
  return melt(d, Math.max(egg(lx, ly, lz, 0.18, 0.31, 0.052), Math.abs(lx) - narrow - 0.02), 0.045);
}

/** The skin as triangles: one point per crossed cell, pulled onto the surface. */
function pigMesh() {
  const g = new Geo();
  const c = 0.03;
  const from: V3 = [-1.32, -1.14, -0.72];
  const [nx, ny, nz] = [108, 70, 49];
  const id = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const f = new Float32Array(nx * ny * nz);
  // In blocks of 4: one far from the skin needs no detail. The far side
  // of the pig is a copy of the near one.
  const mid = (nz - 1) / 2;
  for (let k = 0; k <= mid; k += 4) {
    for (let j = 0; j < ny; j += 4) {
      for (let i = 0; i < nx; i += 4) {
        const rough = pig(from[0] + (i + 1.5) * c, from[1] + (j + 1.5) * c, from[2] + (k + 1.5) * c);
        const far = Math.abs(rough) > c * 7;
        for (let r = k; r < Math.min(k + 4, mid + 1); r++) {
          for (let s = j; s < Math.min(j + 4, ny); s++) {
            for (let t = i; t < Math.min(i + 4, nx); t++) {
              const d = far ? rough : pig(from[0] + t * c, from[1] + s * c, from[2] + r * c);
              f[id(t, s, r)] = d;
              f[id(t, s, nz - 1 - r)] = d;
            }
          }
        }
      }
    }
  }
  const slope = (p: V3): V3 => {
    const e = 0.006;
    return norm([pig(p[0] + e, p[1], p[2]) - pig(p[0] - e, p[1], p[2]), pig(p[0], p[1] + e, p[2]) - pig(p[0], p[1] - e, p[2]), pig(p[0], p[1], p[2] + e) - pig(p[0], p[1], p[2] - e)]);
  };
  const cell = new Int32Array(f.length).fill(-1);
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        if (k >= mid) {
          const twin = cell[id(i, j, nz - 2 - k)] as number;
          if (twin >= 0) {
            const [x = 0, y = 0, z = 0, a = 0, b = 0, d = 0] = g.v.slice(twin * 8, twin * 8 + 6);
            cell[id(i, j, k)] = g.vert([x, y, -z], [a, b, -d]);
          }
          continue;
        }
        let inside = 0;
        for (let q = 0; q < 8; q++) {
          inside += (f[id(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))] as number) < 0 ? 1 : 0;
        }
        if (inside === 0 || inside === 8) {
          continue;
        }
        let p: V3 = [from[0] + (i + 0.5) * c, from[1] + (j + 0.5) * c, from[2] + (k + 0.5) * c];
        for (let s = 0; s < 2; s++) {
          const n = slope(p);
          const d = pig(...p) * 0.9;
          p = [p[0] - n[0] * d, p[1] - n[1] * d, p[2] - n[2] * d];
        }
        cell[id(i, j, k)] = g.vert(p, slope(p));
      }
    }
  }
  const at = (i: number, j: number, k: number) => cell[id(i, j, k)] as number;
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const a = (f[id(i, j, k)] as number) < 0;
        if (a !== (f[id(i + 1, j, k)] as number) < 0) {
          g.quad(at(i, j - 1, k - 1), at(i, j, k - 1), at(i, j, k), at(i, j - 1, k));
        }
        if (a !== (f[id(i, j + 1, k)] as number) < 0) {
          g.quad(at(i - 1, j, k - 1), at(i, j, k - 1), at(i, j, k), at(i - 1, j, k));
        }
        if (a !== (f[id(i, j, k + 1)] as number) < 0) {
          g.quad(at(i - 1, j - 1, k), at(i, j - 1, k), at(i, j, k), at(i - 1, j, k));
        }
      }
    }
  }
  return g;
}

/** The curly tail, thin at the tip. */
function tail() {
  const points = Array.from({ length: 40 }, (_, k): V3 => {
    const t = k / 39;
    const a = t * Math.PI * 3.4;
    const r = 0.1 * smooth(0, 0.35, t) * (1 - 0.25 * t);
    return [-1.13 - t * 0.3, 0.2 + t * 0.06 + r * Math.sin(a), r * Math.cos(a) - r * 0.2];
  });
  return pipe(points, 0.03, true);
}

/* ---------------------------------- shaders --------------------------------- */

const VS = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
uniform mat4 uVP, uM; uniform float uStep, uGo, uTail; out vec3 vP, vN, vL;
void main(){
  vec3 p=aP, n=aN; vL=aP;
  /* Trot: legs across from each other move together */
  float leg=smoothstep(-.46,-.74,p.y)*smoothstep(.3,.5,abs(p.x))*step(uTail,.5), ph=uStep+(p.x*p.z>0.?0.:3.14159);
  float swing=sin(ph)*.5*uGo, down=max(0.,-.5-p.y);
  p.x+=swing*down*leg; p.y+=max(0.,cos(ph))*.1*uGo*leg;
  /* The head nods, the tail wags */
  float head=smoothstep(.72,1.2,p.x), nod=(sin(uStep*2.+.6)*.05*uGo+sin(uStep*.31)*.03)*head;
  vec2 q=p.xy-vec2(.8,.1); p.xy=vec2(.8,.1)+mat2(cos(nod),sin(nod),-sin(nod),cos(nod))*q;
  p.z+=uTail*(-1.13-p.x)*sin(uStep*1.7)*.5;
  p.y+=abs(sin(uStep))*.035*uGo;
  vec4 w=uM*vec4(p,1.); vP=w.xyz; vN=mat3(uM)*n; gl_Position=uVP*w; }`;

const FS = `#version 300 es
precision highp float; in vec3 vP, vN, vL; out vec4 o;
uniform vec3 uCam, uPaper, uInk, uRib; uniform float uTail, uBlink, uGlow; uniform sampler2D uText;
float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
/* Ink lines at whole numbers of q, k wide (0 none, 1 solid) */
float lines(float q,float k){ float w=fwidth(q)*1.1+.001, d=abs(fract(q)-.5)*2.; return smoothstep(1.-k-w,1.-k+w,d)*step(.02,k); }
float seg(vec2 p,vec2 a,vec2 b){ vec2 d=b-a; return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.)); }
float stroke(float d,float r){ float w=fwidth(d); return 1.-smoothstep(r-w,r+w,d); }
void main(){
  vec3 n=normalize(vN), v=normalize(uCam-vP), l=vL; if(dot(n,v)<0.) n=-n;
  float lit=dot(n,normalize(vec3(-.35,.75,.6))), rough=ns(l.xy*vec2(9.,9.)+l.z*7.);
  float shade=clamp(.62-lit*.72+(rough-.5)*.22,0.,.88);
  vec3 base=uPaper; float ink=0.;
  if(uTail>1.5) ink=1.;
  else if(uTail>.5){ ink=max(smoothstep(.5,.35,dot(n,v)),lines(l.x*38.,shade*.8)); }
  else {
    /* The lines wrap the barrel, the legs, the face */
    float bend=l.y*l.y*.22+abs(l.z)*.1, body=l.x+bend*sign(l.x+.05)*.6;
    float legs=smoothstep(-.42,-.6,l.y)*smoothstep(.34,.44,abs(l.x)), face=smoothstep(.86,1.02,l.x);
    float a=lines(body*30.,shade*.9), b=lines(l.y*32.+l.x*3.,shade*.9), c=lines((length((l-vec3(1.72,-.06,0.))*vec3(1.,1.,.9)))*30.,shade*.86);
    ink=mix(mix(a,b,legs),c,face);
    ink=max(ink,lines((l.x*.7+l.y)*30.,clamp((shade-.62)*1.7,0.,.8))*(1.-face)*(1.-legs));
    /* The chart: dashed cuts on the trunk, ribs in colour */
    float trunk=(1.-face)*(1.-legs)*smoothstep(.1,.22,abs(l.z)+smoothstep(.2,.45,abs(l.y))*.2);
    float x0=-.43-l.y*.10, x1=.40+l.y*.12, y0=-.27+l.x*l.x*.12, y1=.20-l.x*l.x*.10;
    float in_=smoothstep(-.006,.006,l.x-x0)*smoothstep(-.006,.006,x1-l.x);
    float rib=in_*smoothstep(-.006,.006,l.y-y0)*smoothstep(-.006,.006,y1-l.y)*step(.2,abs(l.z));
    base=mix(base,mix(uRib,uRib*1.1+.03,uGlow),rib);
    float bones=stroke(abs(fract((l.x+l.y*.18)/.118)-.5)*.118,.017)*rib;
    base=mix(base,uPaper,bones*.55);
    float dashA=step(.38,fract(l.y*11.)), dashB=step(.38,fract(l.x*11.)), cut=0.;
    cut=max(cut,stroke(abs(l.x-x0),.011)*dashA); cut=max(cut,stroke(abs(l.x-x1),.011)*dashA);
    cut=max(cut,stroke(abs(l.y-y0),.011)*dashB*in_); cut=max(cut,stroke(abs(l.y-y1),.011)*dashB*in_);
    cut=max(cut,stroke(abs(l.x-.93-l.y*.1),.011)*dashA*step(-.42,l.y));
    /* Names of the cuts: readable from either side */
    vec2 uv=vec2((l.z>0.?l.x:-l.x)/2.6+.5,.5-l.y/1.3); vec4 t=texture(uText,uv);
    float word=t.r*trunk*step(.18,abs(l.z)), halo=t.g*trunk*step(.18,abs(l.z));
    ink*=1.-halo*.92; ink=max(ink,max(cut*trunk*(1.-halo),word));
    /* Face: eye, brow, mouth, nostrils; the hooves are dark */
    vec2 e=l.xy-vec2(1.335,.225); float open=mix(1.,.12,uBlink), side=step(.08,abs(l.z));
    float eye=stroke(length(e*vec2(1.,1./open)),.036)*side; float white=stroke(length(e*vec2(.8,1./open)),.052)*side;
    ink=mix(ink,0.,white); ink=max(ink,eye); ink*=1.-stroke(length(e-vec2(.012,.013)),.010)*side*step(uBlink,.3);
    ink=max(ink,stroke(abs(length((e-vec2(0.,-.035))*vec2(.85,1.))-.098),.007)*side*step(.02,e.y));
    float m=l.y+.205-(l.x-1.5)*(l.x-1.5)*1.1; ink=max(ink,stroke(abs(m),.0085)*step(1.24,l.x)*step(l.x,1.66)*step(.03,abs(l.z)));
    float front=smoothstep(1.765,1.785,l.x+(l.y+.075)*.24);
    ink=max(ink*(1.-front*.8),front*stroke(length((vec2(abs(l.z),l.y)-vec2(.058,-.068))*vec2(1.,.7)),.026));
    ink=max(ink,smoothstep(-.945,-.955,l.y));
    ink=max(ink,smoothstep(.34,.22,dot(n,v)));
  }
  o=vec4(mix(base,uInk,clamp(ink,0.,1.)),1.); }`;

/** The names of the cuts; green is a wider shadow of them that clears the lines behind. */
function names(gl: WebGL2RenderingContext, host: Element) {
  const el = document.createElement("canvas");
  el.width = 2048;
  el.height = 1024;
  const x = el.getContext("2d");
  if (x) {
    const family = getComputedStyle(host).getPropertyValue("--font-geist-sans") || "sans-serif";
    x.fillStyle = "#000";
    x.fillRect(0, 0, 2048, 1024);
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.lineJoin = "round";
    x.globalCompositeOperation = "lighter";
    // Same scale both ways: 788 pixels are one unit
    const put = (word: string, px: number, py: number, high: number) => {
      x.font = `900 ${high * 788}px ${family}`;
      x.strokeStyle = "#0f0";
      x.lineWidth = 34;
      x.strokeText(word, (px / 2.6 + 0.5) * 2048, (0.5 - py / 1.3) * 1024);
      x.fillStyle = "#f00";
      x.fillText(word, (px / 2.6 + 0.5) * 2048, (0.5 - py / 1.3) * 1024);
    };
    // Drawn twice around the middle, so each side of the pig reads its own
    for (const s of flip) {
      put(s.word, s.at[0], s.at[1], s.high);
    }
  }
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
const flip = [
  { word: "RIBS", at: [-0.01, -0.035], high: 0.25 },
  { word: "LOIN", at: [-0.01, 0.315], high: 0.12 },
  { word: "BELLY", at: [-0.01, -0.375], high: 0.085 },
  { word: "HAM", at: [-0.72, 0.02], high: 0.15 },
  { word: "SHOULDER", at: [0.665, 0.04], high: 0.076 },
] as const;

export interface PigFrame {
  vp: Mat;
  cam: V3;
  time: number;
  /** 0 to 1 while the opening unfolds. */
  burst: number;
  pointer: [number, number];
  wide: boolean;
  scroll: number;
}

/** The pig on an opening's stage. */
export function createPig(gl: WebGL2RenderingContext) {
  const { p, u } = program(gl, VS, FS);
  const body = uploadMesh(gl, pigMesh());
  const curl = uploadMesh(gl, tail());
  const dash = uploadMesh(gl, pipe([[-0.5, 0, 0], [0.5, 0, 0]], 0.011));
  const text = names(gl, document.documentElement);
  const rib = hex("#c98f62");
  return {
    draw({ vp, cam, time, burst, pointer, wide, scroll }: PigFrame) {
      const big = (wide ? 1.12 : 1.06) * (0.6 + 0.4 * burst);
      // In from the left; out to the right with the page
      const x = mix(wide ? -9 : -4, wide ? -0.24 : -0.2, burst) + scroll * scroll * (wide ? 11 : 6);
      const yaw = -0.16 + pointer[0] * 0.55 + Math.sin(time * 0.4) * 0.14;
      const foot = -0.02;
      const at = size(mul(mul(move(x, foot + 1.08 * big, 0), turn("y", yaw)), turn("x", 0.05 + pointer[1] * 0.06)), big);
      gl.useProgram(p);
      gl.uniformMatrix4fv(u("uVP"), false, vp);
      gl.uniform3fv(u("uCam"), cam);
      gl.uniform3fv(u("uPaper"), PAPER);
      gl.uniform3fv(u("uInk"), INK);
      gl.uniform3fv(u("uRib"), rib);
      gl.uniform1f(u("uStep"), time * 4.2 + scroll * 14);
      gl.uniform1f(u("uGo"), 1);
      gl.uniform1f(u("uBlink"), Math.max(0, 1 - Math.abs((time % 3.7) - 3.5) * 9));
      gl.uniform1f(u("uGlow"), 0.5 + 0.5 * Math.sin(time * 1.6));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, text);
      gl.uniform1i(u("uText"), 0);
      const put = (m: { vao: WebGLVertexArrayObject; n: number }, place: Mat, thin: number) => {
        gl.uniform1f(u("uTail"), thin);
        gl.uniformMatrix4fv(u("uM"), false, place);
        gl.bindVertexArray(m.vao);
        gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0);
      };
      put(body, at, 0);
      put(curl, at, 1);
      // The ground runs by underneath
      gl.uniform1f(u("uGo"), 0);
      gl.uniform1f(u("uStep"), 0);
      for (let k = 0; k < 9; k++) {
        const run = (((k * 0.617 - time * 0.34) % 1) + 1) % 1;
        const long = Math.sin(run * Math.PI) * (0.25 + (k % 3) * 0.16) * burst;
        if (long > 0.01) {
          const m = move((run - 0.5) * (wide ? 4.6 : 3.4), foot - 0.02 - (k % 3) * 0.05, 0.3 - (k % 4) * 0.2);
          m[0] = long;
          put(dash, m, 2);
        }
      }
      gl.bindVertexArray(null);
    },
    destroy: () => {
      gl.deleteProgram(p);
      gl.deleteTexture(text);
      for (const m of [body, curl, dash]) {
        gl.deleteVertexArray(m.vao);
      }
    },
  };
}
