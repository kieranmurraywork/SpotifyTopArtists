// The record room: a crate of 12" records on the bar of a dark, late-night place.
// Sizes are roughly inches / 4. The crate's front faces the camera (+z); record 0 is at the front.
import bundle from '/room-lib/index.js';
const { THREE } = bundle;
// same ?v= as this file, so the browser never mixes an old copy with a new one
const { connect, player, fetchTracks, notice } = await import(`./room_player.js${new URL(import.meta.url).search}`);

const SLEEVE = 3.1, THICK = 0.045, SPACING = 0.07;
const FRONT_GAP = 1.4, BACK_GAP = 0.6;        // room for flicked records to fall forward, and to lean back
const LEAN_FORWARD = 0.67, LEAN_BACK = -0.27; // radians
const LIFT = 1.0;                             // how far the record you're on stands proud of the others
const WALL_Z = -8;
const DISC = SLEEVE * .475;                   // a disc's radius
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

// The back of the sleeve: your numbers, then the tracks once they are known. record.rows says where each
// track is written, so a click can find it.
const BACK = 1024;
const backCover = record => drawn(BACK, BACK, (c, w, h) => {
  const edge = 64, inner = w - 2 * edge, line = y => { c.globalAlpha = .2; c.fillRect(edge, y, inner, 2); };
  const { r, g, b } = record.color, bright = r * .2 + g * .7 + b * .1;  // the cover's colour, dark enough to read on
  c.fillStyle = `#${record.color.clone().multiplyScalar(Math.min(.5, .035 / Math.max(bright, .001))).getHexString()}`;
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#f3e6d2'; c.textBaseline = 'top';
  let y = write(c, record.title, edge, 60, inner, 56, 700, 2);
  c.globalAlpha = .75; y = write(c, record.artist, edge, y + 4, inner, 36, 400, 1) + 26;
  line(y); y += 24;
  for (const [column, value, label] of [[0, `Number ${record.rank}`, record.year === 'all' ? `in your all-time top ${record.box.kind}` : `in your top ${record.box.kind} of ${record.year}`],
                                        [1, plays(record), record.year === 'all' ? 'since you first heard it' : `in ${record.year}`],
                                        [2, record.first_played, 'first played']]) {
    const x = edge + column * inner / 3;
    c.globalAlpha = 1; write(c, value, x, y, inner / 3 - 24, 32, 650, 1);
    c.globalAlpha = .6; write(c, label, x, y + 42, inner / 3 - 24, 22, 400, 1);
  }
  y += 92; line(y); y += 22;

  const tracks = record.tracks ?? [], columns = tracks.length <= 12 ? 1 : tracks.length <= 36 ? 2 : 3;
  const tall = Math.min(50, (h - 44 - y) / Math.ceil(tracks.length / columns)), size = Math.min(30, tall * .62);
  const wide = inner / columns;
  record.rows = tracks.map((track, i) => {
    const down = i % Math.ceil(tracks.length / columns), row = {
      x: edge + Math.floor(i / Math.ceil(tracks.length / columns)) * wide, y: y + down * tall, w: wide, h: tall };
    c.font = `400 ${size}px system-ui, sans-serif`;
    c.globalAlpha = .55; c.fillText(i + 1, row.x, row.y + (tall - size) / 2);
    let name = track.name;
    const room = wide - size * 2.4;
    if (c.measureText(name).width > room) {
      while (name && c.measureText(`${name}…`).width > room) name = name.slice(0, -1);
      name = `${name.trimEnd()}…`;
    }
    c.globalAlpha = .95; c.fillText(name, row.x + size * 1.6, row.y + (tall - size) / 2);
    return row;
  });
});

// ---------- the bar ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.autoUpdate = false;  // redrawn only when a record moves (see frame)
renderer.shadowMap.type = THREE.PCFShadowMap;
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
  box(44, 0.5, 14, 0, -0.25, 0.8, new THREE.MeshPhongMaterial({ map: counterWood, specular: 0x5a4030, shininess: 45 }));

  // panelled back wall with a rail, behind the counter
  const panel = new THREE.MeshLambertMaterial({ color: 0x2a1210 });
  const trim = new THREE.MeshLambertMaterial({ color: 0x1b0c08 });
  const wall = [box(50, 16, .3, 0, 2, WALL_Z - .3, panel)];
  for (let x = -22; x <= 22; x += 2.2) wall.push(box(.12, 16, .14, x, 2, WALL_Z - .1, trim));
  for (const mesh of wall) mesh.castShadow = mesh.receiveShadow = false;  // the lamp's shadows don't reach it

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
  const wallLight = new THREE.PointLight(AMBER, 34, 24, 1.6);  // what the bulbs throw on the wall and counter
  wallLight.position.set(1.5, 2.6, WALL_Z + 2.6);
  scene.add(wallLight);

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
  for (const [x, z, bright] of [[-5.3, 1.9, 1], [7.9, -.4, 1], [-5, -2.6, 0], [7.4, -3.6, 0], [2.9, -4.4, 0], [-2.6, -4.8, 0]]) {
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
  const lamp = new THREE.SpotLight(0xffe2bd, 480, 30, .6, .7);  // the lamp over the crate and turntable
  lamp.position.set(2.2, 10.5, 5.5);
  lamp.target.position.set(1, 1, .6);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.bias = -.0004;
  lamp.shadow.normalBias = .02;
  scene.add(lamp, lamp.target);
}

// ---------- the crate and its records ----------
// Two boxes: 12" albums, and 7" singles. A box and everything in it is drawn at the album size, then
// scaled by `scale`. position is the record we're on (fractions = mid-flick), on its way to target.
const newBox = (kind, slots, scale, name) => ({ kind, slots, scale, name, records: [], position: 0, target: 0,
                                                group: new THREE.Group(), goal: new THREE.Vector3(), front: 0, sign: null,
                                                stock: 0, next: null });  // stock: 1 full, 0 sunk out of sight; next: what to fill it with
const albums = newBox('albums', 25, 1, 'ALBUMS'), songs = newBox('songs', 50, .58, 'SONGS');
const boxes = [albums, songs];
let active = albums;
let records = [];  // everything: both boxes, and a record still out from a year we turned away from (`gone`)
let year = 'all';

function paintSign(which) {
  which.sign.map?.dispose();
  which.sign.map = drawn(1024, 256, (c, w, h) => {
    c.fillStyle = '#2a1406'; c.globalAlpha = .82; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '800 150px "Arial Narrow", Impact, sans-serif';
    const words = `TOP ${which.records.length} ${which.name}`;
    c.fillText(year === 'all' ? words : `${words} ${year}`, w / 2, h / 2, w - 60);
  });
  which.sign.opacity = 1;
  which.sign.needsUpdate = true;
}

function buildCrate(which) {
  const { slots, group: crate } = which;
  const depth = FRONT_GAP + slots * SPACING + BACK_GAP, inner = SLEEVE + .25, t = .12;
  which.front = depth / 2 - FRONT_GAP;
  crate.scale.setScalar(which.scale);
  crate.userData.box = which;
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
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, .65), new THREE.MeshLambertMaterial({ transparent: true, opacity: 0 }));
  which.sign = sign.material;
  sign.position.set(0, 1.26, depth / 2 + t + .004);
  crate.add(sign);
  scene.add(crate);
}

const sleeveShape = new THREE.BoxGeometry(SLEEVE, SLEEVE, THICK);
sleeveShape.clearGroups();  // three things to draw per sleeve instead of six: its edges, front and back
sleeveShape.addGroup(0, 24, 0); sleeveShape.addGroup(24, 6, 1); sleeveShape.addGroup(30, 6, 2);

function buildRecord(data, index, home) {
  const record = { ...data, index, box: home, single: home === songs, color: new THREE.Color(0x5a3a26),
                   held: 0, heldWanted: false, deck: 0, deckWanted: false, flipped: false, turn: 0 };
  const edge = new THREE.MeshLambertMaterial({ color: record.color });
  const front = new THREE.MeshLambertMaterial({ emissive: 0xffffff, emissiveIntensity: 0 });
  const back = new THREE.MeshLambertMaterial({ color: record.color, emissive: 0xffffff, emissiveIntensity: 0 });
  Object.assign(record, { edge, front, back, pivot: new THREE.Group() });
  record.sleeve = new THREE.Mesh(sleeveShape, [edge, front, back]);
  record.sleeve.castShadow = record.sleeve.receiveShadow = true;
  record.sleeve.userData.record = record;
  record.pivot.add(record.sleeve);
  scene.add(record.pivot);

  loadCover(record);
  return record;
}

function loadCover(record) {
  const { front, back, edge } = record;
  const show = texture => {
    if (record.thrownAway) { texture.dispose(); return; }
    front.map?.dispose();
    front.map = front.emissiveMap = texture;
    front.needsUpdate = true;
  };
  if (!record.cover) { show(plainCover(record)); return; }
  // singles start with Spotify's smaller picture of the cover; pull() fetches the full one
  const picture = record.single ? record.cover.replace('ab67616d0000b273', 'ab67616d00001e02') : record.cover;
  record.sharp = picture === record.cover;
  new THREE.TextureLoader().setCrossOrigin('anonymous').load(picture, texture => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    const c = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
    c.drawImage(texture.image, 0, 0, 1, 1);  // the cover's average colour, for the spine, back and label
    const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
    record.color.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
    edge.color.copy(record.color);
    if (!back.map) back.color.copy(record.color);
    if (record.sharp && picture !== record.cover) texture.dispose();  // the full one got here first
    else show(texture);
  }, undefined, () => show(plainCover(record)));
}

function throwAway(record) {
  record.thrownAway = true;
  scene.remove(record.pivot);
  for (const material of [record.edge, record.front, record.back]) { material.map?.dispose(); material.dispose(); }
  if (!record.disc) return;
  scene.remove(record.disc);
  for (const material of record.disc.children[1].material) { material.map?.dispose(); material.dispose(); }
}

// ---------- the year ----------
// Fill a box with `which.next`, once its old records have sunk out of sight. A record you have out stays:
// it is used again if it's in the new list, and otherwise leaves once you put it down.
function restock(which) {
  const mine = records.filter(record => record.box === which), out = mine.filter(record => record.held > 0 || record.deck > 0);
  const kept = new Set();
  which.records = which.next.map((data, index) => {
    const same = out.find(record => record.title === data.title && record.artist === data.artist);
    if (!same) return buildRecord(data, index, which);
    kept.add(same);
    same.back.map?.dispose();
    same.back.map = same.back.emissiveMap = null;  // new numbers: drawn again when it's next pulled out
    same.back.needsUpdate = true;
    return Object.assign(same, data, { index, gone: false, cover: data.cover ?? same.cover });
  });
  for (const record of mine) if (!kept.has(record)) { if (out.includes(record)) record.gone = true; else throwAway(record); }
  which.next = null;
  which.position = which.target = 0;
  records = records.filter(record => record.box !== which || record.gone && !record.thrownAway).concat(which.records);
  paintSign(which);
  describe();
}

// Covers and links Spotify has only just given us, for records already in a box or about to be
function fillIn(lists) {
  for (const which of boxes) for (const data of lists[which.kind]) {
    const waiting = which.next?.find(other => other.rank === data.rank);
    if (waiting) { Object.assign(waiting, data); continue; }
    const record = which.records.find(other => other.title === data.title && other.artist === data.artist);
    if (!record) continue;
    const fresh = data.cover && !record.cover;
    Object.assign(record, { cover: data.cover ?? record.cover, link: data.link, uri: data.uri });
    if (fresh) loadCover(record);
  }
  if (current()) describe();
}

let turnedTo = 0;  // goes up with every turn of the dial, so only the last one counts
async function turnTo(wanted) {
  const mine = ++turnedTo;
  $('year').value = wanted;
  paintDial(wanted);
  await new Promise(resolve => setTimeout(resolve, 180));  // turning quickly: wait for where it stops
  if (mine !== turnedTo) return;
  const ask = async extra => {
    const response = await fetch(`/room/crate.json?year=${wanted}${extra}`);
    if (!response.ok) throw new Error(`status ${response.status}`);
    return response.json();
  };
  try {
    const lists = await ask('&saved_only=true');
    if (mine !== turnedTo) return;
    year = wanted;
    putBack();
    for (const which of boxes) which.next = lists[which.kind].map(data => ({ ...data, year: wanted }));
    if (!boxes.some(which => lists[which.kind].some(data => !data.cover || !data.uri))) return lists;
    ask('').then(full => { if (mine === turnedTo) fillIn(full); }).catch(console.warn);  // plain covers until then
    return lists;
  } catch (error) {
    if (mine !== turnedTo) return;
    $('year').value = year;
    paintDial(year);
    if (!records.length) throw error;
    notice("Couldn't load that year. Check the app is still running.");
  }
}
const turnBy = by => {  // -1 is a year earlier, 1 a year later, with "All time" after the newest
  const { options, selectedIndex } = $('year');
  const next = options[selectedIndex - by];
  if (next) turnTo(next.value);
};

// The dial on the bar: a little lit window over a brass knob
const dial = new THREE.Group(), knob = new THREE.Group();
let knobTurn = 0;
const dialWindow = new THREE.MeshBasicMaterial();
function buildDial() {
  const wooden = new THREE.MeshLambertMaterial({ map: wood('#5a2f18', '#1f0d05') });
  const brass = new THREE.MeshPhongMaterial({ color: 0xb98a45, specular: 0xffe0a0, shininess: 60 });
  box(.84, 1.7, .5, 0, .85, 0, wooden, dial);
  const lit = new THREE.Mesh(new THREE.PlaneGeometry(.7, .35), dialWindow);
  lit.position.set(0, 1.44, .256);
  const turned = new THREE.Mesh(new THREE.CylinderGeometry(.24, .26, .16, 32).rotateX(Math.PI / 2), brass);
  const mark = new THREE.Mesh(new THREE.BoxGeometry(.035, .16, .02), new THREE.MeshBasicMaterial({ color: 0x1a0c04 }));
  mark.position.set(0, .13, .09);
  knob.add(turned, mark);
  knob.position.set(0, .93, .32);
  dial.add(lit, knob);
  scene.add(dial);
  paintDial('all');
}
function paintDial(shows) {
  const { options } = $('year');
  knobTurn = (options.length > 1 ? [...options].findIndex(option => option.value === shows) : 0) / 14 * 4.6;
  dialWindow.map?.dispose();
  dialWindow.map = drawn(256, 128, (c, w, h) => {
    c.fillStyle = '#2a0f04'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#ffb45a'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '700 84px ui-monospace, Menlo, monospace';
    c.fillText(shows === 'all' ? 'ALL' : shows, w / 2, h / 2 + 4);
  });
  dialWindow.needsUpdate = true;
}

// ---------- discs ----------
const grooves = drawn(1024, 1024, (c, w) => {
  c.fillStyle = '#17171a'; c.fillRect(0, 0, w, w);
  for (let r = w * .18; r < w * .49; r += 2.5) {
    c.strokeStyle = `rgba(255,255,255,${.03 + Math.random() * .1})`;
    c.beginPath(); c.arc(w / 2, w / 2, r, 0, 7); c.stroke();
  }
});
const vinyl = new THREE.MeshStandardMaterial({ map: grooves, roughness: .35, metalness: .3,
                                               emissive: 0xffffff, emissiveMap: grooves, emissiveIntensity: 1.1 });
const discShape = new THREE.CylinderGeometry(DISC, DISC, .016, 96).rotateX(Math.PI / 2);  // faces +z, like a sleeve
const labelShape = new THREE.CylinderGeometry(SLEEVE * .16, SLEEVE * .16, .02, 48).rotateX(Math.PI / 2);
const bigLabelShape = new THREE.CylinderGeometry(SLEEVE * .23, SLEEVE * .23, .02, 48).rotateX(Math.PI / 2);  // a 7" has a big one
const holeShape = new THREE.CylinderGeometry(SLEEVE * .012, SLEEVE * .012, .024, 16).rotateX(Math.PI / 2);
const holeMaterial = new THREE.MeshBasicMaterial({ color: 0x050505 });

// The paper label: the cover's colour with the names around it, so you can see it turn
const labelTexture = record => drawn(256, 256, (c, w) => {
  c.fillStyle = `#${record.color.getHexString()}`; c.fillRect(0, 0, w, w);
  const { r, g, b } = record.color;
  c.fillStyle = c.strokeStyle = r * .3 + g * .6 + b * .1 > .25 ? '#1a100a' : '#f3e6d2';
  c.textAlign = 'center'; c.textBaseline = 'top';
  write(c, record.title, w / 2, 48, 150, 22, 700, 2);
  write(c, record.artist, w / 2, 164, 170, 17, 400, 2);
  c.globalAlpha = .4; c.lineWidth = 3;
  c.beginPath(); c.arc(w / 2, w / 2, w * .45, 0, 7); c.stroke();
});

function giveDisc(record) {
  if (record.disc) return;
  record.disc = new THREE.Group();
  const label = new THREE.MeshBasicMaterial({ map: labelTexture(record) });
  const side = new THREE.MeshBasicMaterial({ color: record.color });
  record.disc.add(new THREE.Mesh(discShape, vinyl), new THREE.Mesh(record.single ? bigLabelShape : labelShape, [side, label, label]),
                  new THREE.Mesh(holeShape, holeMaterial));
  record.disc.children[0].castShadow = record.disc.children[0].receiveShadow = true;
  scene.add(record.disc);
}

// ---------- the turntable ----------
const PLATTER = new THREE.Vector3(-.35, .62, 0);   // the top of the mat, within the turntable
const ARM_PIVOT = new THREE.Vector3(1.75, .86, -1.2), ARM = 2.3;
const REST = .03;
// How far the arm has to swing for its needle to sit `radius` from the middle of the platter
function swing(radius) {
  const x = ARM_PIVOT.x - PLATTER.x, z = PLATTER.z - ARM_PIVOT.z, across = Math.hypot(x, z);
  return Math.atan2(x, z) - Math.acos((across ** 2 + ARM ** 2 - radius ** 2) / (2 * across * ARM));
}
const deck = new THREE.Group(), arm = { swing: new THREE.Group(), dip: new THREE.Group(), on: 0, radius: DISC, middle: .42 };
const stand = box(SLEEVE + .3, .5, .5, 0, 0, 0, new THREE.MeshLambertMaterial({ color: 0x4a2814 }));

function buildTurntable() {
  const shell = new THREE.MeshStandardMaterial({ map: wood('#5a2f18', '#1f0d05'), roughness: .4 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xcfc4b4, roughness: .3, metalness: .6 });
  const black = new THREE.MeshStandardMaterial({ color: 0x141214, roughness: .6 });
  const round = (radius, height, x, y, z, material, parent = deck) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 64), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  box(4.5, .4, 3.6, 0, .28, 0, shell, deck);
  for (const x of [-1.9, 1.9]) for (const z of [-1.45, 1.45]) round(.18, .1, x, .05, z, black);
  round(1.58, .1, PLATTER.x, .53, PLATTER.z, metal);
  round(1.54, .02, PLATTER.x, .6, PLATTER.z, black);
  round(.035, .14, PLATTER.x, .67, PLATTER.z, metal);
  round(.3, .1, ARM_PIVOT.x, .53, ARM_PIVOT.z, metal);
  round(.1, .32, ARM_PIVOT.x, .68, ARM_PIVOT.z, black);
  arm.swing.position.copy(ARM_PIVOT);
  arm.swing.add(arm.dip);
  deck.add(arm.swing);
  box(.055, .055, ARM + .35, 0, 0, ARM / 2 - .2, metal, arm.dip);
  box(.2, .18, .3, 0, 0, -.45, black, arm.dip);            // counterweight
  box(.16, .07, .3, 0, -.02, ARM - .05, black, arm.dip);   // head
  box(.02, .12, .02, 0, -.09, ARM, metal, arm.dip);        // needle
  const light = new THREE.Mesh(new THREE.SphereGeometry(.045, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffa040 }));
  light.position.set(-1.95, .49, 1.5);
  deck.add(light);
  scene.add(deck);
}

// Darkens the bar behind a pulled-out record
const dim = new THREE.Mesh(new THREE.PlaneGeometry(60, 60),
                           new THREE.MeshBasicMaterial({ color: 0x050302, transparent: true, opacity: 0, depthWrite: false, fog: false }));
dim.renderOrder = 5;
dim.position.z = -5.4;
camera.add(dim);

// ---------- state ----------
// Each record: held (0 in the crate, 1 in your hands), deck (0 to 1: on its way to the turntable, then on it)
const FLICK_HINT = $('hint').textContent;
const current = () => active.records[clamp(Math.round(active.target), 0, active.records.length - 1)];
const inHand = () => records.find(record => record.heldWanted && !record.deckWanted);
const onDeck = () => records.find(record => record.deckWanted);
const needleDown = () => onDeck()?.deck === 1 && arm.on === 1;

function describe() {
  if (!current()) return;
  const record = current(), hand = inHand(), playing = onDeck();
  message(record.title, `${record.artist} · number ${record.rank}${record.year === 'all' ? '' : ` in ${record.year}`} · ${plays(record)}${record === playing ? ' · on the turntable' : ''}`);
  $('previous').disabled = record.index === 0;
  $('next').disabled = record.index === active.records.length - 1;
  for (const { kind } of boxes) $(kind).setAttribute('aria-pressed', kind === active.kind);
  $('pull').textContent = hand ? 'Put back' : record === playing ? 'Take off' : 'Pull out';
  $('play').hidden = $('flip').hidden = !hand;
  $('from').hidden = !(hand?.flipped && hand.tracks?.length);
  $('spotify').hidden = !((hand || record === playing) && record.link);
  if (record.link) $('spotify').href = record.link;
  $('hint').textContent = hand ? hand.flipped && hand.tracks?.length
    ? 'Click a track to play from there. Click anywhere else on the sleeve to flip it back.'
    : 'Click the record to flip it over, or the turntable to play it. Click anywhere else to put it back.' : FLICK_HINT;
  $('deck').hidden = !playing;
  if (playing) {
    $('deck-title').textContent = player.song || playing.title;
    $('deck-artist').textContent = player.song ? `${player.artist} · ${playing.title}` : playing.artist;
    $('back-track').hidden = $('skip').hidden = !player.canSkip;
    $('pause').textContent = player.ended ? 'Play again' : player.playing || !needleDown() ? 'Pause' : 'Play';
    $('pause').disabled = !needleDown() && !player.ended;  // still being put on
  }
}

function goTo(index) {
  putBack();
  active.target = clamp(index, 0, active.records.length - 1);
  describe();
}
const step = by => goTo(Math.round(active.target) + by);

function use(which) {  // turn to the other box
  if (which === active || !which.records.length) return;
  active.target = Math.round(active.target);
  putBack();
  active = which;
  resize();  // on a narrow screen the boxes swap places
  describe();
}

function putBack() {
  const record = inHand();
  if (record) record.heldWanted = false;
}

function pull() {
  if (inHand()) { putBack(); describe(); return; }
  const record = current();
  active.target = record.index;
  if (record.deckWanted) { takeOff(); return; }
  if (record.deck > 0) return;  // still on its way back
  if (record.held === 0) { record.flipped = false; record.turn = 0; }
  record.heldWanted = true;
  if (!record.back.map) drawBack(record);
  if (!record.single) listTracks(record); else $('from').replaceChildren();
  sharpen(record);
  giveDisc(record);
  describe();
}

function sharpen(record) {
  if (record.sharp || !record.cover) return;
  record.sharp = true;
  new THREE.TextureLoader().setCrossOrigin('anonymous').load(record.cover, texture => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    record.front.map?.dispose();
    record.front.map = record.front.emissiveMap = texture;
  });
}

function drawBack(record) {
  record.back.map?.dispose();
  record.back.map = record.back.emissiveMap = backCover(record);
  record.back.needsUpdate = true;
}

// The tracks on the back, and in the "Start from" list for keyboards, screen readers and small screens
async function listTracks(record) {
  if (!record.tracks && record.uri) {
    const tracks = await fetchTracks(record.uri);
    if (tracks.length) { record.tracks = tracks; drawBack(record); }  // none: asked again next time
  }
  if (record !== inHand()) return;
  $('from').replaceChildren(...(record.tracks ?? []).map((track, i) => new Option(`${i + 1}. ${track.name}`, i)));
  describe();
}

function flip() {
  const record = inHand();
  if (record) { record.flipped = !record.flipped; describe(); }
}

function putOn(from = 0) {  // the record in your hands goes on; one already there goes back to the crate
  const record = inHand();
  if (!record) return;
  takeOff();
  player.prepare();
  record.deckWanted = true;
  record.flipped = false;
  record.from = from;
  player.cue(record.tracks, from);
  describe();
}

function takeOff() {
  const record = onDeck();
  if (!record) return;
  player.stop();
  record.deckWanted = record.heldWanted = false;
  describe();
}

// What "Play" starts with: the list's choice while the back is showing, otherwise the first track
const chosenTrack = () => ($('from').hidden ? 0 : Number($('from').value));

function playOrPause() {
  if (inHand()) putOn(chosenTrack());
  else if (onDeck() && (needleDown() || player.ended)) {
    player.prepare();
    if (player.ended) { player.stop(); onDeck().from = 0; }  // the arm goes back over and starts it again
    else if (!player.toggle()) player.start(onDeck(), onDeck().from);
  }
}
player.changed = () => { if (records.length) describe(); };

// ---------- movement ----------
const home = new THREE.Vector3(), above = new THREE.Vector3(), held = new THREE.Vector3();
const homeTurn = new THREE.Quaternion(), heldTurn = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0);
let heldScale = 1, heldRise = 0;
const HELD_DISTANCE = 5;

const shown = { position: new THREE.Vector3(), turn: new THREE.Quaternion() };  // where the sleeve stands while its record plays
const Z = new THREE.Vector3(0, 0, 1), flat = new THREE.Quaternion().setFromAxisAngle(X, -Math.PI / 2);
const landing = new THREE.Vector3(), spot = new THREE.Vector3(), spun = new THREE.Quaternion();

function place(record) {
  const { position, scale, front, group } = record.box;
  const flicked = smooth(clamp(position - record.index));
  const lean = mix(LEAN_BACK, LEAN_FORWARD, flicked);
  const lift = LIFT * smooth(clamp(1 - Math.abs(position - record.index)));
  homeTurn.setFromAxisAngle(X, lean);
  home.set(0, SLEEVE / 2 + lift, 0).applyQuaternion(homeTurn);
  home.y += .1; home.z += front - record.index * SPACING;
  home.multiplyScalar(scale).add(group.position);
  home.y -= 4.4 * scale * (record.gone ? 1 : 1 - smooth(record.box.stock));  // sunk under the bar while restocking

  const { pivot, sleeve } = record;
  pivot.position.copy(home); pivot.quaternion.copy(homeTurn); pivot.scale.setScalar(scale);
  if (record.held > 0) {  // up out of the crate first, then towards you
    const t = smooth(record.held);
    const side = Math.cos(record.turn * Math.PI);  // the disc is on the left once flipped, so shift the other way
    const size = heldScale * (record.single ? .75 : 1);
    held.set(-SLEEVE * size * .21 * side, heldRise, -HELD_DISTANCE).applyMatrix4(camera.matrixWorld);
    above.copy(home); above.y += 3.2;
    pivot.position.multiplyScalar((1 - t) ** 2).addScaledVector(above, 2 * t * (1 - t)).addScaledVector(held, t * t);
    camera.getWorldQuaternion(heldTurn);
    pivot.quaternion.slerp(heldTurn, smooth(clamp((record.held - .25) / .75)));
    pivot.scale.setScalar(mix(scale, size, t));
  }
  const there = smooth(clamp(record.deck / .8));
  if (there > 0) {  // over to its stand; back into the crate it comes down from above
    landing.copy(shown.position).y += SLEEVE * scale / 2;
    above.copy(pivot.position).lerp(landing, .5 * record.held);
    above.y += mix(4.5, .8, record.held);
    pivot.position.multiplyScalar((1 - there) ** 2)
      .addScaledVector(above, 2 * there * (1 - there)).addScaledVector(landing, there * there);
    pivot.quaternion.slerp(shown.turn, there);
    pivot.scale.setScalar(mix(pivot.scale.x, scale, there));
  }
  sleeve.rotation.y = record.turn * Math.PI;

  // in your hands it is lit evenly, so the cover keeps its own colours
  const lit = mix(record.held, .3, there);
  for (const face of [record.front, record.back]) face.emissiveIntensity = .85 * lit;
  record.front.color.setScalar(1 - .85 * lit);
  if (record.back.map) record.back.color.setScalar(1 - .7 * lit);
  if (record.disc) placeDisc(record);
}

function placeDisc(record) {
  const { disc, pivot, sleeve, deck: trip } = record;
  disc.visible = record.held > 0 || trip > 0;
  if (!disc.visible) return;
  pivot.updateMatrixWorld();
  const peeking = .45 * smooth(clamp((record.held - .7) / .3));
  // (in the sleeve's own size: its matrix scales it)
  disc.position.set(SLEEVE * mix(peeking, 1.04, smooth(clamp((trip - .1) / .3))), 0, 0).applyMatrix4(sleeve.matrixWorld);
  sleeve.getWorldQuaternion(disc.quaternion);
  disc.scale.copy(pivot.scale);
  const across = smooth(clamp((trip - .38) / .6));  // out of the sleeve, over, and down onto the platter
  if (across > 0) {
    landing.copy(PLATTER).add(deck.position);
    disc.position.lerp(landing, across).y += Math.sin(across * Math.PI) * .9;
    spun.setFromAxisAngle(Z, -spin.angle);
    disc.quaternion.slerp(spun.premultiply(flat), across);
    disc.scale.setScalar(mix(disc.scale.x, record.box.scale, across));
  }
}

const spin = { angle: 0, speed: 0 };

// Moves every record, the arm and the platter on by dt; true while something other than the platter moves
function advance(dt) {
  let busy = false;
  const towards = (value, wanted, seconds) => {
    if (value === wanted) return value;
    busy = true;
    return clamp(value + Math.sign(wanted - value) * dt / (calm ? .05 : seconds), ...(wanted > value ? [value, wanted] : [wanted, value]));
  };
  for (const record of records) {
    record.held = towards(record.held, record.heldWanted ? 1 : 0, .65);
    const turned = record.flipped ? 1 : 0;
    if (record.turn !== turned) {
      busy = true;
      record.turn += (turned - record.turn) * (1 - Math.exp(-(calm ? 40 : 8) * dt));
      if (Math.abs(turned - record.turn) < .001) record.turn = turned;
    }
    if (record.deckWanted) {  // wait for the last one to clear the platter
      if (!records.some(other => other !== record && other.deck > .35)) record.deck = towards(record.deck, 1, 1.9);
      if (record.deck === 1) { record.held = 0; record.heldWanted = false; }
    } else if (record.deck < 1 || arm.on === 0) record.deck = towards(record.deck, 0, 1.6);
  }
  for (const which of boxes) {
    if (which.next && which.stock === 0) { restock(which); busy = true; }
    which.stock = towards(which.stock, which.next ? 0 : 1, .45);
  }
  const left = records.filter(record => record.gone && record.held === 0 && record.deck === 0);
  if (left.length) { left.forEach(throwAway); records = records.filter(record => !record.thrownAway); }
  const seated = records.find(record => record.deckWanted && record.deck === 1);
  const before = arm.on;
  arm.on = towards(arm.on, seated && !player.ended ? 1 : 0, 1.1);
  if (arm.on === 1 && before < 1) player.start(seated, seated.from);

  if (seated) { arm.radius = DISC * seated.box.scale; arm.middle = seated.single ? .55 : .42; }
  const turning = seated && !player.ended && (arm.on < 1 || player.playing);
  spin.speed += ((turning ? (seated.single ? 45 : 100 / 3) / 60 * 2 * Math.PI : 0) - spin.speed) * (1 - Math.exp(-3 * dt));
  if (!calm) spin.angle += spin.speed * dt;
  const over = smooth(clamp(arm.on / .8));
  arm.swing.rotation.y = -mix(REST, swing(arm.radius * mix(.95, arm.middle, player.progress)), over);
  arm.dip.rotation.x = mix(-.09, .035, smooth(clamp((arm.on - .8) / .2)));  // up while it moves, then down
  return busy;
}

const pointer = { x: 0, y: 0 }, sway = { x: 0, y: 0 };
let distance = 10;
const focus = new THREE.Vector3();

function resize() {
  const width = innerWidth, height = innerHeight;
  // as sharp as the screen, up to about 2.4 million pixels, so a full-screen window stays smooth
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.max(1, Math.sqrt(2.4e6 / (width * height)))));
  renderer.setSize(width, height);
  camera.aspect = width / height;
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const wide = camera.aspect > 1.1;  // turntable beside the crate; on a narrow screen, in front of it
  if (wide) {
    distance = Math.max(11.8, 12.7 / (2 * tan * camera.aspect) + 1);
    focus.set(1.35, 1.35, .2);
    albums.goal.set(0, 0, 0);
    songs.goal.set(-3.3, 0, .27);
    deck.position.set(4.75, 0, 1.1);
    shown.position.set(4.6, .5, -1.5);  // its bottom edge
    stand.position.set(4.6, .25, -1.45);
    dial.position.set(2.4, 0, -.9);
  } else {
    distance = Math.max(18.5, 4.9 / (2 * tan * camera.aspect) + 2);
    focus.set(0, -.1, 1);
    albums.goal.set(active === albums ? 0 : -8, 0, 0);
    songs.goal.set(active === songs ? 0 : 8, 0, .8);
    deck.position.set(0, 0, 4.3);
    shown.position.set(0, 1.5, WALL_Z + .75);
    stand.position.set(0, 1.25, WALL_Z + .5);
    dial.position.set(40, 0, 0);  // no room for it: the year is still in the list below
  }
  shown.turn.setFromAxisAngle(X, -.1);
  scene.fog.near = distance + 4; scene.fog.far = distance + 20;     // never haze over the crate itself
  const seen = 2 * tan * HELD_DISTANCE;                             // height in view where a record is held
  heldScale = Math.min(seen * .6, seen * camera.aspect * .9 / 1.43) / SLEEVE;
  heldRise = seen * .1;
  camera.updateProjectionMatrix();
}

function moveCamera(dt) {
  const ease = 1 - Math.exp(-4 * dt);
  sway.x += (pointer.x - sway.x) * ease;
  sway.y += (pointer.y - sway.y) * ease;
  const around = calm ? 0 : sway.x * .12, up = .5 - (calm ? 0 : sway.y * .04);
  camera.position.set(Math.sin(around) * Math.cos(up), Math.sin(up), Math.cos(around) * Math.cos(up)).multiplyScalar(distance);
  camera.position.add(focus);
  camera.lookAt(focus);
  camera.updateMatrixWorld();
}

let before = performance.now(), shadowsDrawn = false;
function frame(now) {
  const dt = Math.min((now - before) / 1000, .05);
  before = now;
  const ease = 1 - Math.exp(-(calm ? 40 : 11) * dt);
  let moving = advance(dt) || !shadowsDrawn;
  for (const which of boxes) {
    if (which.position !== which.target) {
      moving = true;
      which.position += (which.target - which.position) * ease;
      if (Math.abs(which.target - which.position) < .0005) which.position = which.target;
    }
    if (!which.group.position.equals(which.goal)) {
      moving = true;
      which.group.position.lerp(which.goal, ease);
      if (which.group.position.distanceTo(which.goal) < .002) which.group.position.copy(which.goal);
    }
  }
  moveCamera(dt);
  for (const record of records) if (moving || record.held > 0 || record.deck > 0) place(record);
  if (moving) { renderer.shadowMap.needsUpdate = true; shadowsDrawn = records.length > 0; }
  dim.material.opacity = .62 * smooth(Math.max(0, ...records.map(record => record.held * (1 - clamp(record.deck * 3)))));
  knob.rotation.z += (knobTurn - knob.rotation.z) * ease;
  dim.visible = dim.material.opacity > 0;
  if (!calm) for (const { glow, light, base, depth, seed } of flickering) {
    const t = now / 1000 + seed;
    const value = base * (1 - depth + depth * (Math.sin(t * 5.1) * .5 + Math.sin(t * 8.7 + seed) * .3 + Math.sin(t * 1.9) * .2));
    if (light) light.intensity = value; else glow.material.opacity = value;
  }
  renderer.render(scene, camera);
}

// ---------- mouse, touch and keyboard ----------
const ray = new THREE.Raycaster();
// What is under the pointer: { record, track } (track: a line on its back, or -1), { box } a crate or the
// crate a record belongs to, { deck: true } the turntable and what is on it
function pick(event) {
  ray.setFromCamera(new THREE.Vector2(event.clientX / innerWidth * 2 - 1, 1 - event.clientY / innerHeight * 2), camera);
  const first = ray.intersectObjects([deck, dial, ...boxes.map(({ group }) => group), ...records.map(record => record.sleeve),
                                      ...records.filter(record => record.disc?.visible).map(record => record.disc)], true)[0];
  if (!first) return {};
  const hit = first.object;
  let top = hit;
  while (top.parent && top.parent !== scene) top = top.parent;
  if (top === deck) return { deck: true };
  if (top === dial) return { dial: first.point.x < dial.position.x ? -1 : 1 };
  if (top.userData.box) return { box: top.userData.box };
  const record = hit.userData.record ?? records.find(({ disc }) => disc === top);
  if (record.deckWanted) return { record, deck: true };
  let track = -1;
  if (record.flipped && hit === record.sleeve && first.face.materialIndex === 2 && record.rows) {
    const x = first.uv.x * BACK, y = (1 - first.uv.y) * BACK;
    track = record.rows.findIndex(row => x >= row.x && x < row.x + row.w && y >= row.y && y < row.y + row.h);
  }
  return { record, track, box: record.box };
}

function listen() {
  let drag = null, wheelRest = 0;
  const reach = e => { const { box: under } = pick(e); if (under && !inHand()) use(under); };  // flick the box you're pointing at
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { y: e.clientY, x: e.clientX, from: 0, moved: false };
  });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse') { pointer.x = e.clientX / innerWidth * 2 - 1; pointer.y = e.clientY / innerHeight * 2 - 1; }
    if (!drag) { canvas.style.cursor = inHand()?.flipped && pick(e).track >= 0 ? 'pointer' : ''; return; }
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) {
      drag.moved = true;
      reach({ clientX: drag.x, clientY: drag.y });
      drag.from = active.target;
    }
    if (drag.moved && !inHand()) {  // pull towards you = next record
      canvas.classList.add('dragging');
      active.target = clamp(drag.from + (e.clientY - drag.y) / 45, 0, active.records.length - 1);
      describe();
    }
  });
  const release = e => {
    if (!drag) return;
    const { moved } = drag;
    drag = null;
    canvas.classList.remove('dragging');
    if (moved) { if (!inHand()) goTo(Math.round(active.target)); return; }
    if (e.type === 'pointercancel') return;
    const clicked = pick(e), hand = inHand();
    if (clicked.dial) turnBy(clicked.dial);
    else if (clicked.deck) playOrPause();
    else if (hand && clicked.track >= 0) putOn(clicked.track);
    else if (hand) { if (clicked.record === hand) flip(); else pull(); }
    else if (clicked.box && clicked.box !== active) { use(clicked.box); if (clicked.record) goTo(clicked.record.index); }
    else if (clicked.record && clicked.record !== current()) goTo(clicked.record.index);
    else if (clicked.record) pull();
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    if (inHand() || drag) return;
    if (!wheelRest) reach(e);
    const pixels = e.deltaY * (e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? 400 : 1);
    active.target = clamp(active.target + clamp(pixels / 110, -1, 1), 0, active.records.length - 1);
    describe();
    clearTimeout(wheelRest);
    wheelRest = setTimeout(() => {
      wheelRest = 0;
      if (!drag) { active.target = Math.round(active.target); describe(); }
    }, 140);
  }, { passive: false });

  addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('select')) return;
    const onButton = e.target.closest?.('button, a');
    if (['ArrowRight', 'ArrowDown'].includes(e.key)) step(1);
    else if (['ArrowLeft', 'ArrowUp'].includes(e.key)) step(-1);
    else if (e.key === 'Home') goTo(0);
    else if (e.key === 'End') goTo(active.records.length - 1);
    else if (e.key === 'b') use(active === albums ? songs : albums);
    else if (e.key === 'Escape') { if (inHand()) pull(); }
    else if (e.key === '[') turnBy(-1);
    else if (e.key === ']') turnBy(1);
    else if (e.key === 'f') flip();
    else if (e.key === 'p') playOrPause();
    else if (e.key === 't') takeOff();
    else if (!onButton && (e.key === 'Enter' || e.key === ' ')) pull();
    else return;
    e.preventDefault();
  });
  for (const which of boxes) $(which.kind).onclick = () => use(which);
  $('year').onchange = () => turnTo($('year').value);
  $('previous').onclick = () => step(-1);
  $('next').onclick = () => step(1);
  $('pull').onclick = pull;
  $('flip').onclick = flip;
  $('play').onclick = () => putOn(chosenTrack());
  $('pause').onclick = playOrPause;
  $('take-off').onclick = takeOff;
  $('skip').onclick = player.next;
  $('back-track').onclick = player.back;
}

// ---------- start ----------
buildBar();
buildTurntable();
buildDial();
resize();
addEventListener('resize', resize);
renderer.setAnimationLoop(frame);
connect();
try {
  for (const which of boxes) { which.group.position.copy(which.goal); buildCrate(which); }
  const lists = await turnTo('all');
  if (lists.albums.length) {
    $('year').replaceChildren(new Option('All time', 'all'), ...lists.years.map(each => new Option(each, each)));
    listen();
    $('boxes').hidden = $('controls').hidden = $('hint').hidden = false;
  } else {
    message('The crate is empty', 'Upload your Spotify export on the dashboard to fill it.');
  }
} catch (error) {
  console.error(error);
  message("Couldn't load your records", 'Check the app is still running, then reload this page.');
}
