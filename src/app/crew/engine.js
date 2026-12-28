// Draws the four friends. Every head was rendered from 21 angles (7 across, 3 up and down). A depth picture tells
// where each tuft of wool sits, so the nearest four angles slide onto each other and the head turns smoothly.
// The face is drawn in the head's own coordinates: it stays sewn on while the head moves.
// Units: 1 = 100 px of the master picture; the floor is 0. See design/characters-3d/blender.
export const WHO = ["cloud", "mountain", "leaf", "sun"];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const soft = (t) => { const k = clamp(t); return k * k * (3 - 2 * k); };

// open: eyelids. joy: eyes as laughing arcs. curve and gape: the mouth. brow: slant of the brows. blush: extra red.
const LOOKS = {
  sleep: { open: 0, joy: 0, curve: 0.8, gape: 0, brow: 0, blush: 0 },
  yawn: { open: 0, joy: 0, curve: 0, gape: 1, brow: 0, blush: 0 },
  calm: { open: 1, joy: 0, curve: 0.8, gape: 0, brow: 0, blush: 0 },
  sad: { open: 1, joy: 0, curve: -0.8, gape: 0, brow: 0, blush: 0 },
  cross: { open: 0.75, joy: 0, curve: -0.9, gape: 0, brow: 1, blush: 0 },
  wow: { open: 1.12, joy: 0, curve: 0, gape: 0.55, brow: 0, blush: 0.3 },
  glad: { open: 1, joy: 0, curve: 1, gape: 0.9, brow: 0, blush: 0.2 },
  laugh: { open: 1, joy: 1, curve: 1, gape: 1, brow: 0, blush: 0.4 },
  shy: { open: 1, joy: 1, curve: 0.7, gape: 0, brow: 0, blush: 1 },
};
// cz: middle of the head picture, pz: the point it turns around. eye, cheek: place [across, up]; mouth: [up, width].
// rest: how the friend looks when nobody touches it. pokes: what one, two, three taps do.
const FRIENDS = [
  { cz: 5.25, pz: 4.9, eye: [0.77, 0.2], cheek: [1.27, -0.3], mouth: [-0.46, 0.4], rest: "sleep", pokes: ["wow", "calm", "yawn"], calm: 0.6 },
  { cz: 5.45, pz: 4.9, eye: [0.65, -0.05], cheek: [1.1, -0.48], mouth: [-0.52, 0.27], rest: "sad", pokes: ["cross", "sad", "shy"], calm: 0.8 },
  { cz: 5.7, pz: 5.4, eye: [0.62, -0.28], cheek: [1.05, -0.72], mouth: [-0.72, 0.44], rest: "glad", pokes: ["wow", "laugh", "shy"], calm: 1.25 },
  { cz: 5.35, pz: 5.0, eye: [0.7, 0.32], cheek: [1.12, -0.16], mouth: [-0.32, 0.46], rest: "laugh", pokes: ["laugh", "wow", "laugh"], calm: 1.1 },
];
const HEAD = 6.2 /* Cloud: 6.7 */, BODY = 5.4, ARM = 3.2, SHADE = 9, NECK = 3.45, SHOULDER = [0.98, 3.0];

const V = `#version 300 es
in vec2 a;uniform vec2 view;uniform vec4 box;uniform mat3x2 m;out vec2 p;
void main(){p=mix(box.xy,box.zw,a);vec2 s=m*vec3(p,1.);gl_Position=vec4(s.x/view.x*2.-1.,1.-s.y/view.y*2.,0.,1.);}`;
const PIC = `#version 300 es
precision highp float;in vec2 p;uniform sampler2D art;uniform vec4 box,cell;uniform vec4 tint;out vec4 o;
void main(){vec2 f=(p-box.xy)/(box.zw-box.xy);vec4 c=texture(art,cell.xy+vec2(f.x,1.-f.y)*cell.zw);o=vec4(c.rgb*tint.rgb,c.a)*tint.a;}`;
const FACE = `#version 300 es
precision highp float;in vec2 p;uniform sampler2D art,depth;uniform float cz,pz,who,px;uniform vec2 look,eye,cheek,mouth,gaze;
uniform float open,joy,curve,gape,brow,blush;uniform vec4 tint;out vec4 o;
#define FR (who<.5?6.7:6.2)
const float YS=.139626,PS=.244346;
float deep(vec2 q){vec2 f=clamp(vec2(q.x,cz-pz-q.y)/FR+.5,.02,.98);return texture(depth,vec2((who+f.x)*.25,f.y)).r*2.-.3;}
vec2 turn(vec2 q,float z,vec2 v){float s=sin(v.y),c=cos(v.y);float y=q.y*c+z*s,k=z*c-q.y*s;return vec2(q.x*cos(v.x)+k*sin(v.x),y);}
vec4 cellAt(vec2 g,vec2 q){vec2 f=vec2(q.x,cz-pz-q.y)/FR+.5;if(f.x<.004||f.y<.004||f.x>.996||f.y>.996)return vec4(0.);return texture(art,vec2((g.x+f.x)/7.,(g.y+f.y)/3.));}
float line(float d,float w){return smoothstep(px,-px,d-w);}
float arc(vec2 q,float w,float b){q.x/=w;float y=q.y-b*(1.-q.x*q.x);return length(vec2(max(abs(q.x)-1.,0.)*w,y/sqrt(1.+4.*b*b*q.x*q.x/(w*w))));}
float hash(vec2 q){return fract(sin(dot(q,vec2(12.98,78.23)))*43758.5);}
void main(){
  vec2 q=p-vec2(0.,pz),m=q;float z=0.;
  for(int i=0;i<3;i++){z=deep(m);m+=q-turn(m,z,look);}
  vec2 g=clamp(vec2(look.x/YS+3.,look.y/PS+1.),vec2(0.),vec2(5.999,1.999)),b=floor(g),k=g-b;k=k*k*(3.-2.*k);
  vec4 c=vec4(0.);
  for(int i=0;i<4;i++){vec2 n=b+vec2(float(i&1),float(i>>1));float w=((i&1)==1?k.x:1.-k.x)*(i>1?k.y:1.-k.y);if(w<.004)continue;c+=w*cellAt(n,turn(m,z,vec2((n.x-3.)*YS,(n.y-1.)*PS)));}
  if(c.a<.004){o=vec4(0.);return;}
  vec3 f=c.rgb/c.a,ink=vec3(.075,.07,.085);float thread=.5+.5*sin((m.x*.35+m.y)*95.);
  for(int i=0;i<2;i++){float s=i==0?-1.:1.;
    vec2 h=m-vec2(s*cheek.x,cheek.y);float d=length(h)-.215;
    f=mix(f,f*.72,smoothstep(.07,0.,abs(d-.015))*.6);
    f=mix(f,mix(vec3(.89,.53,.44),vec3(.87,.36,.34),blush)*(.86+.2*thread*smoothstep(.2,.1,length(h)))*(.93+.14*smoothstep(.2,-.2,h.x+h.y*-.6)),line(d+.018*thread,0.));
    vec2 e=m-vec2(s*eye.x,eye.y)-gaze*.05;float shut=smoothstep(.34,.12,open),glad=smoothstep(.35,.65,joy);
    float r=.152*(1.+max(0.,open-1.));vec2 v=e/vec2(1.,mix(1.,clamp(open,.25,1.),.85));float l=length(v);
    float bead=line(l-r,0.)*(1.-shut)*(1.-glad);
    f*=1.-.45*smoothstep(r+.09,r,length(e+vec2(-.025,.03)))*(1.-shut)*(1.-glad);
    vec3 ball=vec3(.035,.032,.045)+vec3(.16,.18,.22)*pow(clamp(1.-l/r,0.,1.),.5)*smoothstep(.1,-.12,v.y)*.5+vec3(.10,.12,.16)*smoothstep(.55*r,r,l)*smoothstep(0.,-r,v.y);
    ball+=vec3(1.)*smoothstep(.045,.028,length(v-vec2(-.05,.058)))+vec3(.35)*smoothstep(.03,.01,length(v-vec2(.055,-.06)));
    f=mix(f,ball,bead);
    float low=arc(e+vec2(0.,-.03),.26,-.115),up=arc(e+vec2(0.,.05),.235,.15);
    float lash=min(low,min(length(vec2(max(0.,abs(abs(e.x)-.255)-.045),e.y-.05+.45*(abs(e.x)-.255))),9.));
    f=mix(f,f*.75,smoothstep(.075,.03,mix(low,up,glad))*max(shut,glad)*.6);
    f=mix(f,ink+.05*thread,line(lash,.04)*shut*(1.-glad));f=mix(f,ink+.05*thread,line(up,.042)*glad);
    float w=arc(e-vec2(0.,.3-brow*.04)+vec2(0.,e.x*s*-.5*brow),.17,.02);f=mix(f,ink+.05*thread,line(w,.038)*smoothstep(.2,.7,brow));
  }
  vec2 q2=m-vec2(0.,mouth.x)-gaze*.03;float w=mouth.y,G=clamp(gape,0.,1.2);
  float smile=arc(q2+vec2(0.,-.02),w*.8,-.17*curve);
  f=mix(f,f*.75,smoothstep(.08,.03,smile)*.5*(1.-step(.3,G)));
  f=mix(f,ink+.05*thread,line(smile,.042)*smoothstep(.34,.14,G));
  if(G>.1){float round_=smoothstep(.5,.1,curve);
    float top=q2.y-.1-.05*q2.x*q2.x/(w*w);vec2 u=vec2(q2.x/w,(q2.y-.1)/(.44*G*w/.44));float bowl=(length(vec2(u.x,min(u.y,0.)*1.0))-1.)*w*.9;
    float open1=max(bowl,top),open2=(length(q2/vec2(w*.42,w*.55*G))-1.)*w*.42,d=mix(open1,open2,round_)-.02;float in_=line(d,0.)*smoothstep(.1,.3,G);
    f=mix(f,f*.7,smoothstep(.06,0.,d)*.5*smoothstep(.1,.3,G));
    vec3 hole=vec3(.10,.055,.075)+.03*thread;float tongue=length((q2+vec2(0.,mix(.3,.2,round_)*w/.44*G))/vec2(w*.55,w*.42*G+.01))-1.;
    hole=mix(hole,vec3(.80,.38,.36)*(.9+.12*thread),smoothstep(.06,-.06,tongue));
    if(who>2.5)hole=mix(hole,vec3(.95,.93,.9),smoothstep(-.012,.012,q2.y-.045)*(1.-round_));
    f=mix(f,hole,in_);}
  o=vec4(f*c.a*tint.rgb,c.a)*tint.a;
}`;

// 2x3 matrices as [a, b, c, d, x, y]: first turn, then move.
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const around = (x, y, r, sx = 1, sy = 1) => { const [c, s] = [Math.cos(r), Math.sin(r)]; const m = [c * sx, s * sx, -s * sy, c * sy, 0, 0]; m[4] = x - m[0] * x - m[2] * y; m[5] = y - m[1] * x - m[3] * y; return m; };

export async function startCrew(canvas, small) {
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power" });
  if (!gl) return null;
  const load = async (name, mips) => {
    // Decoded away from the page's own thread, so loading never makes a scroll stutter.
    const img = await fetch(`/crew/${name}.webp`).then((r) => (r.ok ? r.blob() : Promise.reject(r.status))).then((b) => createImageBitmap(b, { premultiplyAlpha: "premultiply", colorSpaceConversion: "none" }));
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); img.close();
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const link = (frag) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, V], [gl.FRAGMENT_SHADER, frag]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
    gl.bindAttribLocation(p, 0, "a"); gl.linkProgram(p);
    const at = {}; return { p, u: (n) => (at[n] ??= gl.getUniformLocation(p, n)) };
  };
  const [pic, face] = [link(PIC), link(FACE)];
  const heads = [], loading = [];
  const [parts, depth] = [await load("parts", true), await load("depth")];
  const later = gl.getExtension("KHR_parallel_shader_compile");
  for (const x of [pic, face]) while (later && !gl.isContextLost() && !gl.getProgramParameter(x.p, later.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 30));
  if (![pic, face].every((x) => gl.getProgramParameter(x.p, gl.LINK_STATUS))) { console.warn(gl.getProgramInfoLog(face.p), gl.getShaderInfoLog(gl.getAttachedShaders(face.p)[1])); return null; }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(face.p); gl.uniform1i(face.u("art"), 0); gl.uniform1i(face.u("depth"), 1);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, depth); gl.activeTexture(gl.TEXTURE0);

  let clock = 0, slow = 0, sized = false;
  const all = FRIENDS.map((f, i) => ({ f, i, mood: f.rest, since: -9, until: Infinity, taps: 0, look: { ...LOOKS[f.rest] }, yaw: 0, pitch: 0, tilt: 0, lean: 0, arms: [0, 0], y: 0, vy: 0, squash: 0, vs: 0, blink: 1.5 + i * 0.9, act: 2 + i * 1.7, wave: -9, glance: 0 }));
  const feel = (s, mood, secs) => { s.mood = mood; s.since = clock; s.until = clock + secs; };
  const hop = (s, v) => { if (s.y < 0.02) { s.vy = v; s.vs -= 1; } };

  return {
    /** Loads the heads of these friends; draw() leaves out the ones that are not here yet. */
    need: (list) => Promise.all(list.map((i) => (loading[i] ||= load(WHO[i] + (small ? "-s" : ""), true).then((t) => { heads[i] = t; })))),
    /** A tap: every friend answers in its own way, and differently the second and third time. */
    poke(i) {
      const s = all[i], n = s.taps++ % 3;
      feel(s, s.f.pokes[n], [2, 2.6, 3][n]);
      if (i === 0) hop(s, n === 0 ? 4 : 0); else if (i === 1) { s.vs -= 2.3; if (n === 2) hop(s, 3); } else hop(s, i === 2 ? 7 : 5.5);
      if (i === 2 || (i === 3 && n !== 1)) s.wave = clock;
    },
    hello() { all.forEach((s) => { if (s.i === 2 || s.i === 3) { s.wave = clock + s.i * 0.35 - 0.5; hop(s, 4.5); } }); },
    /** spots: [{ x, floor, unit }] in CSS pixels, in drawing order; scene: { asleep, dusk }; eyes: where they look, or null. */
    draw(t, dt, spots, scene, eyes) {
      clock = t; dt = Math.min(dt, 0.05);
      slow = slow * 0.97 + (dt > 0.024 ? 0.03 : 0); if (slow > 0.6) this.half = true; // a slow phone draws every second frame, so scrolling stays smooth
      const dpr = Math.min(devicePixelRatio, 1.5), [vw, vh] = [canvas.clientWidth, canvas.clientHeight], [w, h] = [Math.round(vw * dpr), Math.round(vh * dpr)];
      // The picture is stretched to its box, so it only ever grows. Changing its size at every section costs time (and one Safari build went blank).
      if (canvas.width < w * 0.8 || canvas.height < h * 0.8 || !sized) { canvas.width = sized ? Math.max(w, canvas.width) : w; canvas.height = sized ? Math.max(h, canvas.height) : h; sized = true; }
      gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      const D = scene.dusk || 0, tint = [1 - 0.2 * D, 1 - 0.17 * D, 1 - 0.13 * D];
      for (const { who, x, floor, unit: U } of spots) {
        if (!heads[who]) continue;
        const s = all[who], { f } = s, ease = (k) => 1 - Math.exp(-dt / k), rest = scene.asleep ? (who ? "sleep" : "calm") : f.rest;
        if (t > s.until || (s.until === Infinity && s.mood !== rest)) { s.mood = rest; s.since = t; s.until = Infinity; if (t - s.wave > 6) s.taps = 0; }
        const want = LOOKS[s.mood], mk = ease(s.mood === "sleep" ? 0.35 : 0.11);
        for (const n in want) s.look[n] += (want[n] - s.look[n]) * mk;
        const awake = s.mood !== "sleep", age = t - s.since, beat = t * f.calm + who * 1.9;
        // Now and then a friend does something by itself: looks at a neighbour, waves, sighs.
        if (t > s.act && s.until === Infinity) { s.act = t + 4 + ((who * 7 + Math.floor(t)) % 5); s.glance = [0.3, -0.3, 0, 0.22, -0.25][Math.floor(t + who * 3) % 5]; if (awake && who === 2 && Math.floor(t) % 2) s.wave = t; if (awake && who === 3) s.vs -= 1.2; }
        // Where the head goes
        let yaw = s.glance * (awake ? 1 : 0.3), pitch = awake ? 0.02 : -0.16, tilt = Math.sin(beat * 0.9) * 0.02, lean = Math.sin(beat * 0.7) * 0.012;
        if (eyes && awake) { yaw = clamp((eyes[0] - x) / (U * 9), -1, 1) * 0.4; pitch = clamp((floor - f.pz * U - eyes[1]) / (U * 8), -1, 1) * 0.23; }
        if (s.mood === "laugh") { pitch += 0.05 + Math.sin(t * 13) * 0.02 * soft(1.6 - age); tilt += Math.sin(t * 2.1) * 0.05; }
        if (s.mood === "shy") { yaw += (who === 1 ? -0.34 : 0.3) * soft(age * 1.6); pitch -= 0.1; tilt += 0.08; }
        if (s.mood === "cross") yaw += Math.sin(age * 15) * 0.16 * Math.exp(-age * 1.9);
        if (s.mood === "wow") pitch += 0.09;
        if (s.mood === "yawn") { pitch += 0.17 * Math.sin(clamp(age / 2) * Math.PI); }
        if (who === 2 && awake) tilt += 0.07 * Math.sin(beat * 0.55);
        s.yaw += (clamp(yaw, -0.41, 0.41) - s.yaw) * ease(0.15); s.pitch += (clamp(pitch, -0.24, 0.24) - s.pitch) * ease(0.15); s.tilt += (tilt - s.tilt) * ease(0.2); s.lean += (lean - s.lean) * ease(0.2);
        // Hops with weight: gravity, then one soft squash on landing
        if (s.y > 0 || s.vy > 0) { s.vy -= 34 * dt; s.y += s.vy * dt; if (s.y <= 0) { s.vs -= Math.min(2.3, -s.vy * 0.34); s.y = 0; s.vy = 0; } }
        for (let n = 0; n < 3; n++) { s.vs += (-s.squash * 210 - s.vs * 17) * (dt / 3); s.squash += s.vs * (dt / 3); }
        const breath = Math.sin(beat * (awake ? 1.7 : 1.1)) * (awake ? 0.006 : 0.012), q = clamp(s.squash + breath, -0.1, 0.12);
        s.blink -= dt; if (s.blink < -0.14) s.blink = 1.8 + ((who * 5 + Math.floor(t * 3)) % 7) * 0.5;
        const lid = s.blink < 0 ? Math.abs(s.blink + 0.07) / 0.07 : 1;
        const waving = t > s.wave && t - s.wave < 1.9, up = waving ? (who === 3 ? 1.5 : 2.15) + Math.sin((t - s.wave) * 11) * 0.24 : s.mood === "laugh" ? 0.35 + 0.1 * Math.sin(t * 9) : s.mood === "wow" ? 0.55 : Math.sin(beat) * 0.03;
        const up2 = waving ? 0.1 : up * 0.9;
        const near = who === 3 ? 0 : 1; // Sun waves on the side without the rucksack
        s.arms[near] += (up + s.y * 0.5 - s.arms[near]) * ease(0.09); s.arms[1 - near] += (up2 + s.y * 0.5 - s.arms[1 - near]) * ease(0.09);

        const root = mul([U, 0, 0, -U, x, floor - s.y * U], around(0, 0, -s.lean, 1 - q * 0.6, 1 + q));
        const strip = (M, cx, cy, size, cell, alpha = 1) => {
          gl.useProgram(pic.p); gl.uniform2f(pic.u("view"), vw, vh); gl.uniform4f(pic.u("box"), cx - size / 2, cy - size / 2, cx + size / 2, cy + size / 2);
          gl.uniformMatrix3x2fv(pic.u("m"), false, M); gl.uniform4f(pic.u("cell"), ...cell); gl.uniform4f(pic.u("tint"), ...tint, alpha); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        };
        gl.bindTexture(gl.TEXTURE_2D, parts);
        strip([U, 0, 0, -U, x, floor], 0, 1, SHADE, [0.5 + who / 8, 2 / 3, 1 / 8, 1 / 3], 1 / (1 + s.y * 0.9));
        const arm = (side, a) => strip(mul(root, mul([side, 0, 0, 1, 0, 0], around(SHOULDER[0], SHOULDER[1], a))), 1.7, 2.3, ARM, [who / 8, 2 / 3, 1 / 8, 1 / 3]);
        const high = [0, 1].map((n) => s.arms[n] > 1.1);
        [0, 1].forEach((n) => high[n] && arm(n ? 1 : -1, s.arms[n])); // a raised arm comes from behind
        strip(root, 0, 1.8, BODY, [who / 4, 0, 0.25, 2 / 3]);
        [0, 1].forEach((n) => high[n] || arm(n ? 1 : -1, s.arms[n]));

        const M = mul(root, mul([1, 0, 0, 1, 0, q * 0.5 + breath * 2], around(0, NECK, -s.tilt)));
        gl.useProgram(face.p); gl.bindTexture(gl.TEXTURE_2D, heads[who]);
        const pad = (who ? HEAD : 6.7) / 2; gl.uniform2f(face.u("view"), vw, vh); gl.uniform4f(face.u("box"), -pad, f.cz - pad, pad, f.cz + pad); gl.uniformMatrix3x2fv(face.u("m"), false, M);
        for (const [n, v] of [["cz", f.cz], ["pz", f.pz], ["who", who], ["px", 0.75 / (U * dpr)]]) gl.uniform1f(face.u(n), v);
        gl.uniform2f(face.u("look"), s.yaw, s.pitch); gl.uniform2f(face.u("eye"), ...f.eye); gl.uniform2f(face.u("cheek"), ...f.cheek); gl.uniform2f(face.u("mouth"), ...f.mouth); gl.uniform2f(face.u("gaze"), s.yaw * 2.2, s.pitch * 3);
        gl.uniform1f(face.u("open"), s.look.open * (s.look.open > 0.4 ? lid : 1)); for (const n of ["joy", "curve", "gape", "brow", "blush"]) gl.uniform1f(face.u(n), s.look[n]);
        gl.uniform4f(face.u("tint"), ...tint, 1); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    },
    end() { gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}
