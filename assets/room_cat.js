// A calico cat, curled up asleep on the bar. No model to load: its shape is worked out here from soft blobs that
// melt into each other, and its fur is drawn by the graphics card as many thin layers with holes between the hairs.
// Its own directions: x to its right hip, y up, z towards the room. The counter is at y 0; it is about 3.6 wide.
export const CAT = { x: 27, y: 3, z: 20.6 };  // where it lies on the counter
const AWAKE = 11;  // seconds from being woken to being asleep again
const SLEEPY = .82;  // how far its eyes open
const LAYERS = 22, FAR = 36, FAR_LAYERS = [.55, .37, .18, 0];  // from FAR on single hairs can't be seen: a few layers do

// ---------- shapes: how far a point is from a blob (below 0 inside) ----------
const blob = (x, y, z, a, b = a, c = a) => (px, py, pz) => {
  const u = (px - x) / a, v = (py - y) / b, w = (pz - z) / c, k = Math.hypot(u, v, w);
  return k < 1e-6 ? -Math.min(a, b, c) : k * (k - 1) / Math.hypot(u / a, v / b, w / c);
};
const limb = (from, to, r0, r1 = r0) => {
  const d = to.map((v, i) => v - from[i]), long = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  return (x, y, z) => {
    const t = Math.min(1, Math.max(0, ((x - from[0]) * d[0] + (y - from[1]) * d[1] + (z - from[2]) * d[2]) / long));
    return Math.hypot(x - from[0] - d[0] * t, y - from[1] - d[1] * t, z - from[2] - d[2] * t) - r0 - (r1 - r0) * t;
  };
};
const melt = (soft, ...parts) => (x, y, z) => {
  let d = Infinity;
  for (const part of parts) {
    const e = part(x, y, z), h = Math.max(soft - Math.abs(d - e), 0) / soft;
    d = Math.min(d, e) - (d === Infinity ? 0 : h * h * soft / 4);
  }
  return d;
};

// The surface of a shape as triangles ("surface nets"): one point in every cell of a grid the surface goes through
function skin(shape, [x0, y0, z0], [x1, y1, z1], step) {
  const nx = Math.ceil((x1 - x0) / step) + 1, ny = Math.ceil((y1 - y0) / step) + 1, nz = Math.ceil((z1 - z0) / step) + 1;
  const at = (i, j, k) => i + nx * (j + ny * k), value = new Float32Array(nx * ny * nz), point = new Int32Array(nx * ny * nz).fill(-1);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) value[at(i, j, k)] = shape(x0 + i * step, y0 + j * step, z0 + k * step);
  const position = [], index = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let n = 0, sx = 0, sy = 0, sz = 0;
    const cross = (a, b, c, d, e, f) => {
      const p = value[at(i + a, j + b, k + c)], q = value[at(i + d, j + e, k + f)];
      if (p < 0 === q < 0) return;
      const t = p / (p - q);
      sx += a + (d - a) * t; sy += b + (e - b) * t; sz += c + (f - c) * t; n++;
    };
    for (const a of [0, 1]) for (const b of [0, 1]) { cross(0, a, b, 1, a, b); cross(a, 0, b, a, 1, b); cross(a, b, 0, a, b, 1); }
    if (!n) continue;
    point[at(i, j, k)] = position.length / 3;
    position.push(x0 + (i + sx / n) * step, y0 + (j + sy / n) * step, z0 + (k + sz / n) * step);
  }
  const quad = (a, b, c, d, turned) => { if (Math.min(a, b, c, d) >= 0) index.push(...(turned ? [a, c, b, a, d, c] : [a, b, c, a, c, d])); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const inside = value[at(i, j, k)] < 0;
    if (inside !== value[at(i + 1, j, k)] < 0) quad(point[at(i, j - 1, k - 1)], point[at(i, j, k - 1)], point[at(i, j, k)], point[at(i, j - 1, k)], !inside);
    if (inside !== value[at(i, j + 1, k)] < 0) quad(point[at(i - 1, j, k - 1)], point[at(i - 1, j, k)], point[at(i, j, k)], point[at(i, j, k - 1)], !inside);
    if (inside !== value[at(i, j, k + 1)] < 0) quad(point[at(i - 1, j - 1, k)], point[at(i, j - 1, k)], point[at(i, j, k)], point[at(i - 1, j, k)], !inside);
  }
  const normal = [], e = step * .5;
  for (let i = 0; i < position.length; i += 3) {
    const [x, y, z] = position.slice(i, i + 3);
    const g = [shape(x + e, y, z) - shape(x - e, y, z), shape(x, y + e, z) - shape(x, y - e, z), shape(x, y, z + e) - shape(x, y, z - e)], long = Math.hypot(...g) || 1;
    normal.push(g[0] / long, g[1] / long, g[2] / long);
  }
  return { position, normal, index };
}

// ---------- fur ----------
const VERTEX = `
attribute vec4 lie;     // which way the hairs lie, and how long they are
attribute float layer;  // 0 at the skin, 1 at the tips
attribute float open;   // 0 deep in a fold, 1 in the open
uniform float breath, flick; uniform vec2 ears;  // the flank out, the tip of the tail aside, each ear back
varying vec3 vRest, vNormal2; varying float vLayer, vOpen, vHigh;
#include <common>
#include <fog_pars_vertex>
void main() {
  vRest = position; vLayer = layer; vOpen = open;
  vec3 out_ = position + lie.w * (normal * layer * .62 + lie.xyz * layer * layer * .95);
  out_ += normal * breath * smoothstep(.25, 1., position.y) * exp(-position.x * position.x * .8);
  float tip = smoothstep(.95, -.25, position.x) * flick;
  out_ += vec3(0., abs(tip) * .1, tip * .22);
  float back = (position.x < 0. ? ears.x : ears.y) * smoothstep(.36, .5, position.y);
  vec2 from = out_.yz - vec2(.36, -.03);
  out_.yz += vec2(from.x * (cos(back) - 1.) + from.y * sin(back), -from.x * sin(back) + from.y * (cos(back) - 1.));
  vNormal2 = normalize(mat3(modelMatrix) * normalize(normal + lie.xyz * layer * .5));
  vec4 world = modelMatrix * vec4(out_, 1.);
  vHigh = world.y;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAGMENT = `
uniform vec4 patches[PATCHES]; uniform vec3 tints[PATCHES]; uniform vec3 plain; uniform float ground;
varying vec3 vRest, vNormal2; varying float vLayer, vOpen, vHigh;
#include <common>
#include <fog_pars_fragment>
float hash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
void main() {
  // hairs: little columns out of the skin, each its own length. From far off they are smaller than a dot: draw them solid
  vec3 grid = vRest * 52.; vec3 cell = floor(grid), within = fract(grid) - .5;
  vec3 aside = vec3(hash(cell), hash(cell + 7.3), hash(cell + 13.7)) - .5;
  float tall = .45 + .55 * hash(cell + 3.1), far = smoothstep(.5, 1.6, length(fwidth(grid)));
  float thin = length(within - aside * .5) - .62 * (1. - vLayer / tall);
  if (vLayer > .01 && mix(thin, vLayer - .55, far) > 0.) discard;
  // the coat: patches with ragged edges
  vec3 p = vRest + (vec3(noise(vRest * 3.1), noise(vRest * 3.1 + 9.), noise(vRest * 3.1 + 21.)) - .5) * .5
                 + (hash(cell + 1.7) - .5) * .05;
  vec3 colour = plain;
  for (int i = 0; i < PATCHES; i++) if (patches[i].w > 0.) colour = mix(colour, tints[i], smoothstep(.03, -.03, distance(p, patches[i].xyz) - patches[i].w));
  colour *= .84 + .3 * mix(hash(cell + 5.), .5, far);
  // light: the lamps above and in front, the glow of the bottles behind; darker between the hairs and near the counter
  vec3 n = normalize(vNormal2);
  float above = max(0., dot(n, normalize(vec3(-.45, .8, -.3))) * .85 + .15), behind = max(0., dot(n, normalize(vec3(.8, .45, .2))));
  vec3 light = vec3(.17, .1, .07) + vec3(1., .68, .43) * above * 1.25 + vec3(.9, .42, .16) * behind * .4;
  light *= mix(.42 + .58 * vLayer, .74, far) * (.45 + .55 * smoothstep(0., .6, vHigh - ground)) * (.22 + .78 * vOpen);
  gl_FragColor = vec4(colour * light, 1.);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// Returns { group, touch (shapes to aim a ray at: its fur is far too fine for that), wake(), awake, changed() (set by
// the room), move(dt, camera, calm) }
export function buildCat({ THREE, scene, drawn, place: { x, y, z } = CAT, turn = -Math.PI / 2 }) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.rotation.y = turn;
  scene.add(group);

  const GINGER = new THREE.Color('#c06a24'), BLACK = new THREE.Color('#3a2c26'), WHITE = new THREE.Color('#f1e6d6');
  function fur({ position, normal, index }, parent, lie, long, patches, near) {  // near: what can put it in shadow
    const shape = new THREE.InstancedBufferGeometry(), all = [], open = [];
    for (let i = 0; i < position.length; i += 3) {
      const p = position.slice(i, i + 3), n = normal.slice(i, i + 3), way = lie(...p), along = way[0] * n[0] + way[1] * n[1] + way[2] * n[2];
      const flat = way.map((v, k) => v - along * n[k]), size = Math.hypot(...flat) || 1;
      all.push(...flat.map(v => v / size), long(...p));
      let seen = 0;
      for (const out of [.12, .28, .5]) seen += Math.min(1, Math.max(0, near(...p.map((v, k) => v + n[k] * out)) / out)) / 3;
      open.push(seen);
    }
    shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    shape.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    shape.setAttribute('lie', new THREE.Float32BufferAttribute(all, 4));
    shape.setAttribute('open', new THREE.Float32BufferAttribute(open, 1));
    shape.setAttribute('layer', new THREE.InstancedBufferAttribute(Float32Array.from([...FAR_LAYERS, ...Array.from({ length: LAYERS }, (_, i) => 1 - i / (LAYERS - 1))]), 1));
    shape.setIndex(index);
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: { PATCHES: patches.length }, fog: true,
      uniforms: { breath: { value: 0 }, flick: { value: 0 }, ears: { value: new THREE.Vector2() }, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), plain: { value: WHITE }, ground: { value: y },
                  patches: { value: patches.map(([px, py, pz, r]) => new THREE.Vector4(px, py, pz, r)) }, tints: { value: patches.map(each => each[4]) } },
    });
    const mesh = new THREE.Mesh(shape, material);
    mesh.onBeforeRender = (renderer, scene_, camera) => { shape.instanceCount = FAR_LAYERS.length + (camera.position.distanceTo(group.position) > FAR ? 0 : LAYERS); };
    parent.add(mesh);
    return material.uniforms;
  }

  // ---------- body: curled round, the hip to the right, the shoulder to the left ----------
  const trunk = melt(.34, blob(.55, .66, -.42, .86, .68, .66), blob(-.2, .74, -.46, .9, .66, .6), blob(-.85, .62, -.12, .6, .6, .66), blob(-.1, .42, .1, .8, .4, .55));
  const body = melt(.13, trunk, blob(.88, .6, .16, .68, .6, .64), blob(-.98, .5, .22, .42, .46, .42));  // the hip and the shoulder stand out
  const paws = melt(.12, limb([-1.2, .22, .5], [-.72, .15, 1.02], .2, .15), limb([-.75, .2, .6], [-.3, .14, 1.0], .18, .14), limb([.75, .2, .85], [.12, .15, .98], .19, .15));
  const flatBelow = shape => (px, py, pz) => Math.max(shape(px, py, pz), .02 - py);
  const path = new THREE.CatmullRomCurve3([[1.3, .3, -.5], [1.72, .22, .15], [1.5, .19, .88], [.95, .18, 1.3], [.45, .17, 1.42], [.05, .16, 1.42], [-.28, .14, 1.32]].map(p => new THREE.Vector3(...p)));
  const bits = path.getPoints(18).map(p => p.toArray());
  const tail = melt(.08, ...bits.slice(1).map((p, i) => limb(bits[i], p, .185 - .05 * (i / 18) ** 2, .185 - .05 * ((i + 1) / 18) ** 2)));
  const chin = blob(-.78, .5, .85, .46, .42, .46), all = (px, py, pz) => Math.min(body(px, py, pz), paws(px, py, pz), tail(px, py, pz), chin(px, py, pz));
  const whole = skin(flatBelow(melt(.12, body, paws)), [-1.75, -.1, -1.4], [1.85, 1.8, 1.4], .05);
  const round = (px, py, pz) => [-(pz - .35), -.35, px];  // from the shoulder over the back to the tail
  const flank = fur(whole, group, round, (px, py, pz) => paws(px, py, pz) < .06 && body(px, py, pz) > .05 ? .06 : .17, [
    [.85, 1.2, -.6, .68, BLACK], [-.45, 1.3, -.45, .5, GINGER], [1.35, .8, .35, .48, GINGER], [-1.3, .8, -.35, .42, BLACK], [.3, .75, .4, .2, GINGER]], all);

  // ---------- tail: round the front, its tip by the chin ----------
  const line = path.getPoints(40);
  const along = (px, py, pz) => { let best = 0, near = Infinity; line.forEach((p, i) => { const d = (p.x - px) ** 2 + (p.y - py) ** 2 + (p.z - pz) ** 2; if (d < near) { near = d; best = i; } }); const a = line[Math.max(0, best - 1)], b = line[Math.min(40, best + 1)]; return [b.x - a.x, b.y - a.y, b.z - a.z]; };
  const brush = fur(skin(tail, [-.65, -.1, -.85], [2.05, .65, 1.75], .045), group, along, () => .17, [[1.55, .2, 0, 1.08, BLACK], [.85, .2, 1.35, .34, GINGER], [-.1, .2, 1.4, .6, BLACK]], all);

  // ---------- head: its chin on its paws ----------
  const head = new THREE.Group();
  const DOWN = new THREE.Vector3(-.78, .56, .82), UP = new THREE.Vector3(-.84, 1.36, .74);  // asleep, and looking up
  head.rotation.set(.2, .16, .12);
  const asleep = head.quaternion.clone(), gaze = new THREE.Object3D();
  gaze.position.copy(UP);
  group.add(gaze);
  // its neck: inside the rest while it sleeps, and between the shoulders and the head when that comes up
  const neck = new THREE.Group(), nape = new THREE.Vector3(-.86, .62, .06), scruff = blob(0, 0, 0, .38, .38, .56);
  group.add(neck);
  fur(skin(scruff, [-.5, -.5, -.7], [.5, .5, .7], .05), neck, () => [0, 0, -1], () => .15, [[.42, .1, -.1, .34, BLACK], [-.4, .25, .2, .3, GINGER]], scruff);
  group.add(head);
  const face = melt(.14, blob(0, .04, -.02, .5, .42, .46), blob(-.21, -.1, .17, .26, .22, .24), blob(.21, -.1, .17, .26, .22, .24),
                    blob(0, -.04, .34, .13, .15, .2));
  const muzzle = melt(.05, face, blob(-.085, -.15, .44, .12, .095, .11), blob(.085, -.15, .44, .12, .095, .11), blob(0, -.235, .38, .1, .07, .1));
  const ear = side => (px, py, pz) => {  // a hollow, pointed leaf
    const v = (py - .28) / .42, u = (px - side * (.3 + v * .06)) / (.225 * Math.max(.02, 1 - v) ** .75 + .01), w = pz + .04 + v * .05 - .1 * u * u;
    return Math.max(Math.abs(u) * .2 - .2, Math.abs(w) - .035, -v * .4, (v - 1) * .4);
  };
  const scalp = fur(skin(melt(.09, muzzle, ear(-1), ear(1)), [-.75, -.55, -.65], [.75, .85, .7], .03), head,
      (px, py, pz) => [px, py + .08, pz - .62], (px, py, pz) => py > .42 ? .035 : pz > .3 ? .035 : .05 + Math.min(.08, Math.max(0, .3 - pz) * .16),
      [[-.42, .4, .03, .47, GINGER], [.42, .4, 0, .47, BLACK], [-.36, .72, 0, .25, GINGER]], muzzle);

  // ---------- its face ----------
  const dark = new THREE.MeshBasicMaterial({ color: 0x1a0f0b }), pink = new THREE.MeshBasicMaterial({ color: 0x8e4a3c }), inner = new THREE.MeshBasicMaterial({ color: 0x7a4034 });
  const thread = (points, thick, material) => { const line_ = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), 16, thick, 6), material); head.add(line_); return line_; };
  const onFace = (px, py, out = .02) => { let pz = .8; while (pz > 0 && muzzle(px, py, pz) > out) pz -= .004; return [px, py, pz]; };
  // An open eye lies on the face as a sheet of points. Shut, they are all on one line; its picture doesn't squash with
  // them, so the lids seem to slide over it
  const iris = drawn(256, 256, (c, w) => {
    const g = c.createRadialGradient(w / 2, w / 2, w * .1, w / 2, w / 2, w * .5);
    g.addColorStop(0, '#c8b04a'); g.addColorStop(.55, '#9a9a3c'); g.addColorStop(.85, '#5c6526'); g.addColorStop(1, '#20200e');
    c.fillStyle = g; c.fillRect(0, 0, w, w);
    c.fillStyle = '#070504'; c.beginPath(); c.ellipse(w / 2, w / 2, w * .19, w * .33, 0, 0, 7); c.fill();
    c.fillStyle = 'rgba(255,225,180,.9)'; c.beginPath(); c.arc(w * .4, w * .33, w * .05, 0, 7); c.fill();
  });
  const lid = u => .03 + (u < 0 ? -.03 * (1 + u) - .022 * -u : -.03 * (1 - u) + .05 * u);  // the line it shuts along, u from the nose (-1) out (1)
  function buildEye(side) {
    const parts = [[1.16, .034, dark], [1, .042, new THREE.MeshBasicMaterial({ map: iris })]].map(([size, out, material]) => {
      const shape = new THREE.PlaneGeometry(2, 2, 24, 8), { position, uv } = shape.attributes, shutAt = [], openAt = [], high = [];
      for (let i = 0; i < position.count; i++) {
        const u = position.getX(i), v = position.getY(i), px = .2 + u * .1 * size, half = (v > 0 ? .083 : .072) * size * Math.max(0, 1 - u * u) ** .55, level = .05 + .016 * u;
        shutAt.push(...onFace(side * px, .03 + lid(u), out - .012));
        openAt.push(...onFace(side * px, level + v * half, out));
        high.push([.03 + lid(u), level + v * half]);
      }
      if (side < 0) shape.index.array.reverse();
      const mesh = new THREE.Mesh(shape, material);
      head.add(mesh);
      return { mesh, set(open) {
        mesh.visible = open > .04;
        for (let i = 0; i < position.count; i++) {
          for (let k = 0; k < 3; k++) position.array[i * 3 + k] = shutAt[i * 3 + k] + (openAt[i * 3 + k] - shutAt[i * 3 + k]) * open;
          uv.setXY(i, .5 + (position.array[i * 3] * side - .2) / .21, .5 + (high[i][0] + (high[i][1] - high[i][0]) * open - .055) / .21);
        }
        position.needsUpdate = uv.needsUpdate = true;
      } };
    });
    return open => parts.forEach(part => part.set(open));
  }
  const shut = [], eyes = [], linings = [];
  for (const side of [-1, 1]) {
    shut.push(thread([[.105, -.022], [.15, -.03], [.2, -.018], [.25, .012], [.29, .05]].map(([px, py]) => onFace(side * px, py + .03, .03)), .012, dark));
    eyes.push(buildEye(side));
    thread([[0, -.125], [.015, -.165], [.06, -.19], [.105, -.18]].map(([px, py]) => onFace(side * px, py, .022)), .006, dark);
    for (const [py, up, out] of [[-.13, .05, .58], [-.16, -.02, .6], [-.185, -.1, .54]]) {
      const [a, b, c] = onFace(side * .12, py, .01);
      thread([[a, b, c], [side * (.12 + out * .5), b + up * .6 + .03, c - .02], [side * (.12 + out), b + up, c - .16]], .0028, new THREE.MeshBasicMaterial({ color: 0xb09a84 }));
    }
    const leaf = new THREE.Shape([[-.13, 0], [.13, 0], [.03, .27], [0, .3], [-.03, .27]].map(p => new THREE.Vector2(...p)));
    const lining = new THREE.Mesh(new THREE.ShapeGeometry(leaf), inner);
    lining.position.set(side * .018, 0, .058);
    lining.rotation.set(-.12, 0, side * -.05);
    const root = new THREE.Group();  // so it goes back with its ear
    root.position.set(side * .3, .36, -.03);
    root.add(lining);
    head.add(root);
    linings.push(root);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(.05, 16, 10), pink);
  nose.scale.set(1, .68, .6);
  nose.position.set(...onFace(0, -.085, .015));
  head.add(nose);

  // ---------- the shadow it lies in ----------
  const under = drawn(256, 256, (c, w) => {
    const g = c.createRadialGradient(w / 2, w / 2, w * .2, w / 2, w / 2, w / 2);
    g.addColorStop(0, 'rgba(0,0,0,.85)'); g.addColorStop(.62, 'rgba(0,0,0,.5)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, w);
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: under, transparent: true, depthWrite: false }));
  shadow.position.set(.05, .012, .05);
  group.add(shadow);
  const touch = [[group, .05, .3, .05, 1.8, 1.3, 1.35], [head, 0, .08, 0, .6, .62, .55]].map(([parent, px, py, pz, a, b, c]) => {
    const shape = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), dark);
    shape.position.set(px, py, pz);
    shape.scale.set(a, b, c);
    shape.visible = false;  // (a ray still finds it)
    parent.add(shape);
    return shape;
  });

  // ---------- alive ----------
  const ease = (from, to, t) => { const k = Math.min(1, Math.max(0, (t - from) / (to - from))); return k * k * k * (k * (6 * k - 15) + 10); };
  const twitch = (t, long) => (t > 0 && t < long ? Math.sin(t / long * Math.PI * 2) * Math.sin(t / long * Math.PI) : 0);
  const point = new THREE.Vector3(), soon = () => 20 + Math.random() * 40;  // seconds to the next flick
  let time = 0, up = Infinity, next = soon(), flicking = null, open = -1;  // up: seconds since it was woken
  function pose(lift, opened, breath) {
    head.position.lerpVectors(DOWN, UP, lift);
    head.position.y += breath * .3;
    head.quaternion.slerpQuaternions(asleep, gaze.quaternion, lift);
    neck.position.lerpVectors(nape, head.position, .5);
    neck.lookAt(group.localToWorld(point.copy(head.position)));
    neck.scale.setScalar(.75 + .25 * lift);
    if (opened === open) return;
    open = opened;
    for (const set of eyes) set(open);
    for (const line_ of shut) line_.visible = open <= .04;
  }
  const cat = {
    group, touch, changed() {},
    get awake() { return up < AWAKE; },
    wake() { if (!cat.awake) { up = 0; cat.changed(); } },  // (clicking it again while it is awake changes nothing)
    move(dt, camera, calm) {
      const was = cat.awake;
      time += dt; up += dt;
      if (was && !cat.awake) cat.changed();
      if (cat.awake) gaze.lookAt(camera.position);
      if (calm) { pose(cat.awake ? 1 : 0, cat.awake ? SLEEPY : 0, 0); return; }
      const round_ = time % 3.8, breath = .05 * ease(0, 1.5, round_) * (1 - ease(1.6, 3.3, round_));
      flank.breath.value = breath;
      const lift = ease(0, 1.9, up) * (1 - ease(8.6, AWAKE, up));
      const slow = 1 - ease(4, 4.8, up) * (1 - ease(5.1, 6, up));  // a slow blink: how a cat says it trusts you
      pose(lift, Math.round(SLEEPY * ease(.7, 1.7, up) * slow * (1 - ease(7.6, 9.2, up)) * 100) / 100, breath);
      if (!cat.awake) next -= dt;
      if (next < 0) { flicking = { at: time, ear: Math.random() < .6 ? Math.random() < .5 ? 'x' : 'y' : null }; next = soon(); }
      if (!flicking) return;
      const since = time - flicking.at;
      if (flicking.ear) scalp.ears.value[flicking.ear] = .55 * Math.abs(twitch(since, .5));
      else brush.flick.value = twitch(since, 1.6);
      linings.forEach((root, i) => { root.rotation.x = -scalp.ears.value[i ? 'y' : 'x']; });
      if (since > 1.6) flicking = null;
    },
  };
  pose(0, 0, 0);
  return cat;
}
