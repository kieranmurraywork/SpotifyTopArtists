// The record room: a crate of 12" records on the bar of a dark, late-night place.
// Sizes are roughly inches / 4. The crate's front faces the camera (+z); record 0 is at the front.
import bundle from '/room-lib/index.js';
const { THREE } = bundle;
// same ?v= as this file, so the browser never mixes an old copy with a new one
const { connect } = await import(`./room_player.js${new URL(import.meta.url).search}`);

const SLEEVE = 3.1, THICK = 0.045, SPACING = 0.07;
const FRONT_GAP = 1.4, BACK_GAP = 0.6;        // room for flicked records to fall forward, and to lean back
const LEAN_FORWARD = 0.67, LEAN_BACK = -0.27; // radians
const LIFT = 1.0;                             // how far the record you're on stands proud of the others
const WALL_Z = -8;
const AMBER = 0xffa64d;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const $ = id => document.getElementById(id);
const clamp = (x, low = 0, high = 1) => Math.min(high, Math.max(low, x));
const smooth = x => x * x * (3 - 2 * x);
const mix = (a, b, t) => a + (b - a) * t;

function message(title, detail = '') {
  $('title').textContent = title;
  $('detail').textContent = detail;
}

// ---------- drawn textures ----------
function drawn(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function wood(base, grain, lines = 160) {
  return drawn(1024, 256, (c, w, h) => {
    c.fillStyle = base; c.fillRect(0, 0, w, h);
    c.strokeStyle = grain;
    for (let i = 0; i < lines; i++) {
      const y = Math.random() * h, bend = (Math.random() - .5) * 14;
      c.globalAlpha = .08 + Math.random() * .3;
      c.lineWidth = .5 + Math.random() * 1.8;
      c.beginPath(); c.moveTo(0, y); c.bezierCurveTo(w * .3, y + bend, w * .7, y - bend, w, y); c.stroke();
    }
  });
}

// Writes text over as many lines as it needs (at most maxLines); returns the y below it.
function write(c, text, x, y, width, size, weight, maxLines) {
  c.font = `${weight} ${size}px system-ui, sans-serif`;
  const lines = [''];
  for (const word of text.split(/\s+/)) {
    const longer = (lines.at(-1) + ' ' + word).trim();
    if (c.measureText(longer).width <= width || !lines.at(-1)) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] += '…'; }
  for (const line of lines) { c.fillText(line, x, y, width); y += size * 1.2; }
  return y;
}

const plays = record => `${record.plays.toLocaleString('en-GB')} ${record.plays === 1 ? 'play' : 'plays'}`;

const plainCover = record => drawn(512, 512, (c, w, h) => {
  c.fillStyle = '#3b2418'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#f3e6d2'; c.textBaseline = 'top';
  const y = write(c, record.title, 40, 60, w - 80, 52, 700, 5);
  c.globalAlpha = .7; write(c, record.artist, 40, y + 16, w - 80, 32, 400, 2);
});

const backCover = record => drawn(768, 768, (c, w, h) => {
  c.fillStyle = `#${record.color.clone().lerp(new THREE.Color(0x120c09), .72).getHexString()}`;
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#f3e6d2'; c.textBaseline = 'top';
  let y = write(c, record.title, 60, 64, w - 120, 58, 700, 4);
  c.globalAlpha = .75; write(c, record.artist, 60, y + 8, w - 120, 36, 400, 2);
  y = 430;
  for (const [label, value] of [['In your all-time top albums', `Number ${record.rank}`],
                                ['Played', plays(record).replace('plays', 'times').replace('play', 'time')],
                                ['First played', record.first_played]]) {
    c.globalAlpha = .6; write(c, label, 60, y + 6, 330, 24, 400, 1);
    c.globalAlpha = 1; write(c, value, 400, y, w - 460, 32, 650, 1);
    y += 84;
    c.globalAlpha = .2; c.fillRect(60, y - 24, w - 120, 2);
  }
});

// ---------- the bar ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.autoUpdate = false;  // redrawn only when a record moves (see frame)
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);
const canvas = renderer.domElement;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0706);
scene.fog = new THREE.Fog(0x0b0706, 14, 30);
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 60);
scene.add(camera);

const flickering = [];  // {light or sprite, base, seed}
const glowTexture = drawn(128, 128, (c, w) => {
  const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  g.addColorStop(0, 'rgba(255,220,170,1)'); g.addColorStop(.15, 'rgba(255,170,90,.55)');
  g.addColorStop(.5, 'rgba(255,130,50,.12)'); g.addColorStop(1, 'rgba(255,120,40,0)');
  c.fillStyle = g; c.fillRect(0, 0, w, w);
});

function glow(x, y, z, size, strength = 1) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: strength }));
  sprite.position.set(x, y, z);
  sprite.scale.setScalar(size);
  scene.add(sprite);
  return sprite;
}

function box(w, h, d, x, y, z, material, parent = scene) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function buildBar() {
  const counterWood = wood('#2b160d', '#0d0502', 260);
  counterWood.wrapS = counterWood.wrapT = THREE.RepeatWrapping;
  counterWood.repeat.set(3, 3);
  box(44, 0.5, 14, 0, -0.25, 0.8, new THREE.MeshStandardMaterial({ map: counterWood, roughness: .32, metalness: .1 }));

  // panelled back wall with a rail, behind the counter
  const panel = new THREE.MeshLambertMaterial({ color: 0x2a1210 });
  const trim = new THREE.MeshLambertMaterial({ color: 0x1b0c08 });
  box(50, 16, .3, 0, 2, WALL_Z - .3, panel);
  for (let x = -22; x <= 22; x += 2.2) box(.12, 16, .14, x, 2, WALL_Z - .1, trim);

  // two sagging strings of small bulbs
  const bulb = new THREE.SphereGeometry(.07, 12, 8);
  const lit = new THREE.MeshBasicMaterial({ color: 0xffe0b0 });
  const wire = new THREE.LineBasicMaterial({ color: 0x080403 });
  for (const [height, sag, offset] of [[3.2, .75, 0], [1.9, .6, 2.4]]) {
    for (let span = -3; span < 3; span++) {
      const points = [];
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        points.push(new THREE.Vector3(offset + (span + t) * 5, height - sag * 4 * t * (1 - t), WALL_Z + .35));
      }
      scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), wire));
      for (let i = 2; i <= 24; i += 4) {
        const mesh = new THREE.Mesh(bulb, lit);
        mesh.position.copy(points[i]).y -= .1;
        scene.add(mesh);
        flickering.push({ glow: glow(mesh.position.x, mesh.position.y, mesh.position.z + .1, 1.1, .75),
                          base: .75, depth: .06, seed: Math.random() * 100 });
      }
    }
  }
  for (const x of [-7, 0, 7]) {  // what the bulbs throw on the wall and counter
    const light = new THREE.PointLight(AMBER, 14, 12);
    light.position.set(x, 2.4, WALL_Z + 1.4);
    scene.add(light);
  }

  // candles in glasses around the crate
  // (unlit materials: a light this close would bleach them)
  const glassTexture = drawn(8, 128, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#ffb35c'); g.addColorStop(.35, '#e0702a'); g.addColorStop(1, '#5a1f0c');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  });
  const glass = new THREE.MeshBasicMaterial({ map: glassTexture });
  const wax = new THREE.MeshBasicMaterial({ color: 0xf0a050 });
  const flame = new THREE.MeshBasicMaterial({ color: 0xfff0cc });
  for (const [x, z, bright] of [[-3.4, 1.7, 1], [3.6, .5, 1], [-5, -2.6, 0], [5.4, -3.2, 0], [2.9, -4.4, 0], [-2.6, -4.8, 0]]) {
    const candle = new THREE.Mesh(new THREE.CylinderGeometry(.22, .18, .42, 24), [glass, wax, wax]);
    candle.position.set(x, .21, z);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(.045, 10, 10), flame);
    tip.scale.y = 2.2;
    tip.position.set(x, .52, z);
    scene.add(candle, tip);
    // a little towards the camera, so the counter doesn't slice through the glow
    flickering.push({ glow: glow(x * .95, .85, z + .7, 1.5, .7), base: .7, depth: .2, seed: x * 7 });
    if (bright) {
      const light = new THREE.PointLight(0xff8a3c, 9, 9);
      light.position.set(x, .9, z);
      scene.add(light);
      flickering.push({ light, base: 9, depth: .15, seed: x * 7 });
    }
  }

  scene.add(new THREE.HemisphereLight(0xffd9b0, 0x2a1408, .5));
  const lamp = new THREE.SpotLight(0xffe2bd, 420, 30, .42, .8);  // the lamp over the crate
  lamp.position.set(1.5, 10.5, 5.5);
  lamp.target.position.set(0, 1.4, 0);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.bias = -.0004;
  lamp.shadow.normalBias = .02;
  scene.add(lamp, lamp.target);
}

// ---------- the crate and its records ----------
let records = [], packFront = 0;

function buildCrate(count) {
  const depth = FRONT_GAP + count * SPACING + BACK_GAP, inner = SLEEVE + .25, t = .12;
  packFront = depth / 2 - FRONT_GAP;
  const crate = new THREE.Group();
  const board = new THREE.MeshLambertMaterial({ map: wood('#a8713f', '#4d2c12') });
  const post = new THREE.MeshLambertMaterial({ map: wood('#8a5a30', '#3d220d') });
  box(inner, .08, depth, 0, .04, 0, board, crate);
  const slat = .76;
  for (const y of [.42, 1.26]) {
    box(inner + 2 * t, slat, t, 0, y, depth / 2 + t / 2, board, crate);
    box(inner + 2 * t, slat, t, 0, y, -depth / 2 - t / 2, board, crate);
    for (const side of [-1, 1]) box(t, slat, depth, side * (inner / 2 + t / 2), y, 0, board, crate);
  }
  for (const x of [-1, 1]) for (const z of [-1, 1])
    box(.2, 1.62, .2, x * (inner / 2 - .02), .82, z * (depth / 2 - .02), post, crate);
  const stencil = drawn(1024, 256, (c, w, h) => {
    c.fillStyle = '#2a1406'; c.globalAlpha = .82; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '800 150px "Arial Narrow", Impact, sans-serif';
    c.fillText(`TOP ${count} ALBUMS`, w / 2, h / 2, w - 60);
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, .65),
                              new THREE.MeshLambertMaterial({ map: stencil, transparent: true }));
  sign.position.set(0, 1.26, depth / 2 + t + .004);
  crate.add(sign);
  scene.add(crate);
}

const sleeveShape = new THREE.BoxGeometry(SLEEVE, SLEEVE, THICK);

function buildRecord(data, index) {
  const record = { ...data, index, color: new THREE.Color(0x5a3a26) };
  const edge = new THREE.MeshLambertMaterial({ color: record.color });
  const front = new THREE.MeshLambertMaterial({ emissive: 0xffffff, emissiveIntensity: 0 });
  const back = new THREE.MeshLambertMaterial({ color: record.color, emissive: 0xffffff, emissiveIntensity: 0 });
  Object.assign(record, { edge, front, back, pivot: new THREE.Group() });
  record.sleeve = new THREE.Mesh(sleeveShape, [edge, edge, edge, edge, front, back]);
  record.sleeve.castShadow = record.sleeve.receiveShadow = true;
  record.sleeve.userData.record = record;
  record.pivot.add(record.sleeve);
  scene.add(record.pivot);

  const show = texture => { front.map = front.emissiveMap = texture; front.needsUpdate = true; };
  if (!data.cover) { show(plainCover(record)); return record; }
  new THREE.TextureLoader().setCrossOrigin('anonymous').load(data.cover, texture => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    show(texture);
    const c = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
    c.drawImage(texture.image, 0, 0, 1, 1);  // the cover's average colour, for the spine, back and label
    const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
    record.color.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
    edge.color.copy(record.color);
    if (!back.map) back.color.copy(record.color);
    if (out.record === record) label.color.copy(record.color);
  }, undefined, () => show(plainCover(record)));
  return record;
}

// One disc, moved into whichever sleeve is pulled out
const label = new THREE.MeshBasicMaterial({ color: 0x884422 });
const disc = new THREE.Group();
{
  const grooves = drawn(1024, 1024, (c, w) => {
    c.fillStyle = '#17171a'; c.fillRect(0, 0, w, w);
    for (let r = w * .18; r < w * .49; r += 2.5) {
      c.strokeStyle = `rgba(255,255,255,${.03 + Math.random() * .1})`;
      c.beginPath(); c.arc(w / 2, w / 2, r, 0, 7); c.stroke();
    }
  });
  const vinyl = new THREE.MeshStandardMaterial({ map: grooves, roughness: .35, metalness: .3,
                                                 emissive: 0xffffff, emissiveMap: grooves, emissiveIntensity: 1.1 });
  const flat = (radius, thick, material) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, thick, 96), material);
    mesh.rotation.x = Math.PI / 2;
    disc.add(mesh);
  };
  flat(SLEEVE * .475, .016, vinyl);
  flat(SLEEVE * .16, .02, label);
  flat(SLEEVE * .012, .024, new THREE.MeshBasicMaterial({ color: 0x050505 }));
}

// Darkens the bar behind a pulled-out record
const dim = new THREE.Mesh(new THREE.PlaneGeometry(60, 60),
                           new THREE.MeshBasicMaterial({ color: 0x050302, transparent: true, opacity: 0, depthWrite: false, fog: false }));
dim.renderOrder = 5;
dim.position.z = -5.4;
camera.add(dim);

// ---------- state ----------
let position = 0, target = 0;                                  // which record we're on; fractions = mid-flick
const out = { record: null, wanted: false, amount: 0, flipped: false, turn: 0 };

const FLICK_HINT = $('hint').textContent;
const current = () => records[clamp(Math.round(target), 0, records.length - 1)];

function describe() {
  const record = current();
  message(record.title, `${record.artist} · number ${record.rank} · ${plays(record)}`);
  $('previous').disabled = record.index === 0;
  $('next').disabled = record.index === records.length - 1;
  $('pull').textContent = out.wanted ? 'Put back' : 'Pull out';
  $('flip').hidden = !out.wanted;
  $('spotify').hidden = !(out.wanted && record.link);
  if (record.link) $('spotify').href = record.link;
  $('hint').textContent = out.wanted ? 'Click the record to flip it over. Click anywhere else to put it back.' : FLICK_HINT;
}

function goTo(index) {
  out.wanted = false;
  target = clamp(index, 0, records.length - 1);
  describe();
}
const step = by => goTo(Math.round(target) + by);

function pull() {
  if (out.wanted) { out.wanted = false; describe(); return; }
  const record = current();
  target = record.index;
  if (out.record && out.record !== record) { out.amount = 0; place(out.record); }  // still going back: finish now
  Object.assign(out, { record, wanted: true });
  if (out.amount === 0) { out.flipped = false; out.turn = 0; }
  if (!record.back.map) {
    record.back.map = record.back.emissiveMap = backCover(record);
    record.back.color.set(0xffffff);
    record.back.needsUpdate = true;
  }
  label.color.copy(record.color);
  record.sleeve.add(disc);
  describe();
}
const flip = () => { if (out.wanted) out.flipped = !out.flipped; };

// ---------- movement ----------
const home = new THREE.Vector3(), above = new THREE.Vector3(), held = new THREE.Vector3();
const homeTurn = new THREE.Quaternion(), heldTurn = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0);
let heldScale = 1, heldShift = 0, heldRise = 0;
const HELD_DISTANCE = 5;

function place(record) {
  const flicked = smooth(clamp(position - record.index));
  const lean = mix(LEAN_BACK, LEAN_FORWARD, flicked);
  const lift = LIFT * smooth(clamp(1 - Math.abs(position - record.index)));
  homeTurn.setFromAxisAngle(X, lean);
  home.set(0, SLEEVE / 2 + lift, 0).applyQuaternion(homeTurn);
  home.y += .1; home.z += packFront - record.index * SPACING;

  const amount = record === out.record ? out.amount : 0;
  const { pivot, sleeve } = record;
  if (amount === 0) {
    pivot.position.copy(home); pivot.quaternion.copy(homeTurn); pivot.scale.setScalar(1);
    sleeve.rotation.y = 0;
  } else {  // up out of the crate first, then towards you
    const t = smooth(amount);
    held.set(heldShift * out.side, heldRise, -HELD_DISTANCE).applyMatrix4(camera.matrixWorld);
    above.copy(home); above.y += 3.2;
    pivot.position.copy(home).multiplyScalar((1 - t) ** 2)
      .addScaledVector(above, 2 * t * (1 - t)).addScaledVector(held, t * t);
    camera.getWorldQuaternion(heldTurn);
    pivot.quaternion.slerpQuaternions(homeTurn, heldTurn, smooth(clamp((amount - .25) / .75)));
    pivot.scale.setScalar(mix(1, heldScale, t));
    sleeve.rotation.y = out.turn * Math.PI;
    disc.position.x = SLEEVE * .45 * smooth(clamp((amount - .7) / .3));
  }
  // in your hands it is lit evenly, so the cover keeps its own colours
  for (const face of [record.front, record.back]) face.emissiveIntensity = .85 * amount;
  record.front.color.setScalar(1 - .85 * amount);
  if (record.back.map) record.back.color.setScalar(1 - .7 * amount);
}

const pointer = { x: 0, y: 0 }, sway = { x: 0, y: 0 };
let distance = 10;

function resize() {
  const width = innerWidth, height = innerHeight;
  // as sharp as the screen, up to about 2.6 million pixels, so a full-screen window stays smooth
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.max(1, Math.sqrt(2.6e6 / (width * height)))));
  renderer.setSize(width, height);
  camera.aspect = width / height;
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  distance = Math.max(10.4, 4.6 / (2 * tan * camera.aspect) + 2);   // the whole crate fits on a narrow phone
  scene.fog.near = distance + 4; scene.fog.far = distance + 20;     // never haze over the crate itself
  const seen = 2 * tan * HELD_DISTANCE;                             // height in view where a record is held
  heldScale = Math.min(seen * .6, seen * camera.aspect * .9 / 1.43) / SLEEVE;
  heldShift = -SLEEVE * heldScale * .21;                            // room for the disc peeking out
  heldRise = seen * .1;
  camera.updateProjectionMatrix();
}

function moveCamera(dt) {
  const ease = 1 - Math.exp(-4 * dt);
  sway.x += (pointer.x - sway.x) * ease;
  sway.y += (pointer.y - sway.y) * ease;
  const around = calm ? 0 : sway.x * .12, up = .5 - (calm ? 0 : sway.y * .04);
  camera.position.set(Math.sin(around) * Math.cos(up), Math.sin(up), Math.cos(around) * Math.cos(up)).multiplyScalar(distance);
  camera.position.y += 1.45;
  camera.lookAt(0, 1.45, 0);
  camera.updateMatrixWorld();
}

let before = performance.now(), shadowsDrawn = false;
function frame(now) {
  const dt = Math.min((now - before) / 1000, .05);
  before = now;
  const quick = calm ? 40 : 11;
  const moving = position !== target || out.record || !shadowsDrawn;
  position += (target - position) * (1 - Math.exp(-quick * dt));
  if (Math.abs(target - position) < .0005) position = target;
  if (out.record) {
    out.amount = clamp(out.amount + (out.wanted ? 1 : -1) * dt / (calm ? .05 : .65));
    out.turn += ((out.flipped ? 1 : 0) - out.turn) * (1 - Math.exp(-(calm ? 40 : 8) * dt));
    out.side = Math.cos(out.turn * Math.PI);  // the disc is on the left once flipped, so shift the other way
  }
  moveCamera(dt);
  records.forEach(place);
  if (moving) { renderer.shadowMap.needsUpdate = true; shadowsDrawn = records.length > 0; }
  if (out.record && !out.wanted && out.amount === 0) { out.record.sleeve.remove(disc); out.record = null; }
  dim.material.opacity = .62 * smooth(out.amount);
  if (!calm) for (const { glow, light, base, depth, seed } of flickering) {
    const t = now / 1000 + seed;
    const value = base * (1 - depth + depth * (Math.sin(t * 5.1) * .5 + Math.sin(t * 8.7 + seed) * .3 + Math.sin(t * 1.9) * .2));
    if (light) light.intensity = value; else glow.material.opacity = value;
  }
  renderer.render(scene, camera);
}

// ---------- mouse, touch and keyboard ----------
const ray = new THREE.Raycaster();
function recordAt(event) {
  ray.setFromCamera(new THREE.Vector2(event.clientX / innerWidth * 2 - 1, 1 - event.clientY / innerHeight * 2), camera);
  return ray.intersectObjects(records.map(r => r.sleeve), false)[0]?.object.userData.record;
}

function listen() {
  let drag = null, wheelRest;
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { y: e.clientY, x: e.clientX, from: target, moved: false };
  });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse') { pointer.x = e.clientX / innerWidth * 2 - 1; pointer.y = e.clientY / innerHeight * 2 - 1; }
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) drag.moved = true;
    if (drag.moved && !out.wanted) {  // pull towards you = next record
      canvas.classList.add('dragging');
      target = clamp(drag.from + (e.clientY - drag.y) / 45, 0, records.length - 1);
      describe();
    }
  });
  const release = e => {
    if (!drag) return;
    const { moved } = drag;
    drag = null;
    canvas.classList.remove('dragging');
    if (moved) { if (!out.wanted) goTo(Math.round(target)); return; }
    if (e.type === 'pointercancel') return;
    const record = recordAt(e);
    if (out.wanted) { if (record === out.record) flip(); else pull(); }
    else if (record && record !== current()) goTo(record.index);
    else if (record) pull();
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    if (out.wanted || drag) return;
    const pixels = e.deltaY * (e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? 400 : 1);
    target = clamp(target + clamp(pixels / 110, -1, 1), 0, records.length - 1);
    describe();
    clearTimeout(wheelRest);
    wheelRest = setTimeout(() => { if (!drag) { target = Math.round(target); describe(); } }, 140);
  }, { passive: false });

  addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const onButton = e.target.closest?.('button, a');
    if (['ArrowRight', 'ArrowDown'].includes(e.key)) step(1);
    else if (['ArrowLeft', 'ArrowUp'].includes(e.key)) step(-1);
    else if (e.key === 'Home') goTo(0);
    else if (e.key === 'End') goTo(records.length - 1);
    else if (e.key === 'Escape') { if (out.wanted) pull(); }
    else if (e.key === 'f') flip();
    else if (!onButton && (e.key === 'Enter' || e.key === ' ')) pull();
    else return;
    e.preventDefault();
  });
  $('previous').onclick = () => step(-1);
  $('next').onclick = () => step(1);
  $('pull').onclick = pull;
  $('flip').onclick = flip;
}

// ---------- start ----------
buildBar();
resize();
addEventListener('resize', resize);
renderer.setAnimationLoop(frame);
connect();
try {
  const response = await fetch('/room/crate.json');
  if (!response.ok) throw new Error(`status ${response.status}`);
  const albums = await response.json();
  if (albums.length) {
    buildCrate(albums.length);
    records = albums.map(buildRecord);
    listen();
    describe();
    $('controls').hidden = $('hint').hidden = false;
  } else {
    message('The crate is empty', 'Upload your Spotify export on the dashboard to fill it.');
  }
} catch (error) {
  console.error(error);
  message("Couldn't load your records", 'Check the app is still running, then reload this page.');
}
