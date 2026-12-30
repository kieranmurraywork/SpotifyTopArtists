// The record room: a crate of 12" records on the bar of a dark, late-night place.
// Sizes are roughly inches / 4. The crate's front faces the camera (+z); record 0 is at the front.
import bundle from '/room-lib/index.js';
const { THREE } = bundle;
// same ?v= as this file, so the browser never mixes an old copy with a new one
const { connect, player, fetchTracks, notice } = await import(`./room_player.js${new URL(import.meta.url).search}`);

const { buildRoom, buildArmchair, ROOM } = await import(`./room_bar.js${new URL(import.meta.url).search}`);
const { buildFurniture } = await import(`./room_furniture.js${new URL(import.meta.url).search}`);
const { buildFrames, FRAMES } = await import(`./room_frames.js${new URL(import.meta.url).search}`);
const { buildJukebox, JUKEBOX } = await import(`./room_jukebox.js${new URL(import.meta.url).search}`);
const { buildHouseLights, buildWallLights, fader, strongColour, SOFT_WHITE } = await import(`./room_lights.js${new URL(import.meta.url).search}`);
const { buildCalendar } = await import(`./room_calendar.js${new URL(import.meta.url).search}`);
const { chatter } = await import(`./room_chatter.js${new URL(import.meta.url).search}`);
const { buildWindow, WINDOW } = await import(`./room_window.js${new URL(import.meta.url).search}`);
const { buildSwitches } = await import(`./room_switches.js${new URL(import.meta.url).search}`);
const { buildGlobe, GLOBE } = await import(`./room_globe.js${new URL(import.meta.url).search}`);
const { buildCabinet, CABINET } = await import(`./room_cabinet.js${new URL(import.meta.url).search}`);
const { buildCat, CAT } = await import(`./room_cat.js${new URL(import.meta.url).search}`);
const { buildIncense } = await import(`./room_incense.js${new URL(import.meta.url).search}`);

const SLEEVE = 3.1, THICK = 0.045, SPACING = 0.07;
const FRONT_GAP = 1.4, BACK_GAP = 0.6;        // room for flicked records to fall forward, and to lean back
const LEAN_FORWARD = 0.67, LEAN_BACK = -0.27; // radians
const LIFT = 1.0;                             // how far the record you're on stands proud of the others
const WALL_Z = ROOM.left;                       // the wall behind the records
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
  const facts = record.box.facts?.(record) ?? [[0, `Number ${record.rank}`, record.year === 'all' ? `in your all-time top ${record.box.kind}` : `in your top ${record.box.kind} of ${record.year}`],
                                              [1, plays(record), record.year === 'all' ? 'since you first heard it' : `in ${record.year}`],
                                              [2, record.first_played, 'first played']];
  for (const [column, value, label] of facts) {
    const x = edge + column * inner / 3;
    let size = 32;  // smaller if it has to be, so a long date isn't cut short
    for (; size > 20; size--) { c.font = `650 ${size}px system-ui, sans-serif`; if (c.measureText(value).width <= inner / 3 - 24) break; }
    c.globalAlpha = 1; write(c, value, x, y + (32 - size), inner / 3 - 24, size, 650, 1);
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
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 120);
scene.add(camera);

// A curl of smoke from a candle that has just gone out
const wisps = [];  // {sprite, age, from}
function wisp(x, y, z) {
  for (let i = 0; i < 5; i++) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTexture, transparent: true, depthWrite: false, opacity: 0 }));
    scene.add(sprite);
    wisps.push({ sprite, age: -i * .16, from: [x, y, z] });
  }
}
function driftWisps(dt) {
  for (const each of [...wisps]) {
    const { sprite, from: [x, y, z] } = each, t = clamp((each.age += dt) / 2.4);
    sprite.position.set(x + Math.sin(t * 5 + y) * .12 * t, y + t * 1.7, z);
    sprite.scale.setScalar(.12 + t * .5);
    sprite.material.opacity = each.age > 0 ? .3 * Math.sin(Math.PI * Math.sqrt(t)) : 0;
    if (t < 1) continue;
    scene.remove(sprite); sprite.material.dispose();
    wisps.splice(wisps.indexOf(each), 1);
  }
}
const smokeTexture = drawn(64, 64, (c, w) => {
  const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  g.addColorStop(0, 'rgba(214,190,170,.8)'); g.addColorStop(1, 'rgba(214,190,170,0)');
  c.fillStyle = g; c.fillRect(0, 0, w, w);
});

const flickering = [];  // {light or sprite, base, seed}
const candleGlows = [];  // {glow, flame: where it belongs}
const glowTexture = drawn(128, 128, (c, w) => {
  const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  g.addColorStop(0, 'rgba(255,220,170,1)'); g.addColorStop(.15, 'rgba(255,170,90,.55)');
  g.addColorStop(.5, 'rgba(255,130,50,.12)'); g.addColorStop(1, 'rgba(255,120,40,0)');
  c.fillStyle = g; c.fillRect(0, 0, w, w);
});

function glow(x, y, z, size, strength = 1, inFront = false) {  // inFront: around a lamp, never cut by it
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: !inFront, opacity: strength }));
  sprite.position.set(x, y, z);
  sprite.scale.setScalar(size);
  scene.add(sprite);
  return sprite;
}
glow.texture = glowTexture;

function box(w, h, d, x, y, z, material, parent = scene) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

let armchair;  // { chair, facing }
const switches = buildSwitches({ THREE, scene });
const house = buildHouseLights();
const UNIT = { x: 1.4, wide: 16.4, top: 0 };
let cabinet, bay = 0;  // the doors under the records, and the one you are at
const sideboard = new THREE.Group();  // what the records stand on; resize() sets how far it reaches
function buildBar() {
  buildRoom({ THREE, scene, box, drawn, wood, glow });
  buildFurniture({ THREE, scene, drawn, glow, ROOM, switches, calm });
  armchair = buildArmchair({ THREE, scene, box, drawn, glow, switches });
  const counterWood = wood('#2b160d', '#0d0502', 260);
  counterWood.wrapS = counterWood.wrapT = THREE.RepeatWrapping;
  counterWood.repeat.set(2, 2);
  box(UNIT.wide, .5, 1, 0, -.25, .5, new THREE.MeshPhongMaterial({ map: counterWood, specular: 0x5a4030, shininess: 45 }), sideboard);
  const skin = new THREE.MeshLambertMaterial({ map: wood('#3a1c0f', '#120603'), emissive: 0x1c0b05 });
  cabinet = buildCabinet({ THREE, scene, drawn, wood, skin, floor: ROOM.floor });  // the front of it, with the doors
  sideboard.behind = box(15.8, -ROOM.floor - .5, 1, 0, (ROOM.floor - .5) / 2, 0, skin, sideboard);  // and the rest, back to the wall
  sideboard.behind.castShadow = false;
  sideboard.position.set(UNIT.x, 0, ROOM.left);
  scene.add(sideboard);

  const wallLight = new THREE.PointLight(AMBER, 34, 24, 1.6);  // what the bulbs throw on the wall and counter
  wallLight.position.set(1.5, 2.6, WALL_Z + 2.6);
  scene.add(wallLight);
  house.add(wallLight);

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
  const coldGlass = new THREE.MeshBasicMaterial({ map: glassTexture, color: 0x4a3a34 }), coldWax = new THREE.MeshBasicMaterial({ color: 0x5a3a22 });
  for (const each of [glass, wax, flame, coldGlass, coldWax]) { each.userData.own = true; house.paint(each); }
  const candles = [[-5.3, 1.9, 1], [7.9, -.4, 1], [-5, -2.6, 0], [7.4, -3.6, 0], [2.9, -4.4, 0], [-2.6, -4.8, 0]];
  candles.forEach(([x, z, bright], i) => {
    const candle = new THREE.Mesh(new THREE.CylinderGeometry(.22, .18, .42, 24), [glass, wax, wax]);
    candle.position.set(x, .21, z);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(.045, 10, 10), flame);
    tip.scale.y = 2.2;
    tip.position.set(x, .52, z);
    scene.add(candle, tip);
    const lights = [{ glow: glow(x, .6, z, 1.5, .7), base: .7, depth: .2, seed: x * 7 }];
    lights[0].glow.material.userData.own = true;
    candleGlows.push({ glow: lights[0].glow, flame: new THREE.Vector3(x, .6, z) });
    if (bright) {
      const light = new THREE.PointLight(0xff8a3c, 9, 9);
      light.position.set(x, .9, z);
      scene.add(light);
      lights.push({ light, base: 9, depth: .15, seed: x * 7 });
    }
    flickering.push(...lights);
    switches.add(`candle ${i + 1}`, [.9, 1.2, .9], [x, .5, z], (on, atOnce) => {
      tip.visible = on;
      candle.material = on ? [glass, wax, wax] : [coldGlass, coldWax, coldWax];
      for (const each of lights) {  // (a light that is only at 0 costs no pause, as one taken away would)
        each.off = !on;
        if (each.light) each.light.intensity = on ? each.base : 0; else each.glow.visible = on;
      }
      if (!on && !atOnce) wisp(x, .6, z);
    });
  });

  const everywhere = new THREE.HemisphereLight(0xffd9b0, 0x2a1408, .5);
  scene.add(everywhere);
  house.add(everywhere, 0x8fa4e0, .3);  // a little moonlight, enough to find your way
  const lamp = new THREE.SpotLight(0xffe2bd, 480, 30, .6, .7);  // the lamp over the crate and turntable
  lamp.position.set(2.2, 10.5, 5.5);
  lamp.target.position.set(1, 1, .6);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.bias = -.0004;
  lamp.shadow.normalBias = .02;
  scene.add(lamp, lamp.target);
  house.add(lamp);
  house.dims(scene, [cabinet.group]);  // (behind its doors the cabinet has its own light)
  house.paint(cabinet.handles);
  switches.add('house', null, null, (on, atOnce) => house.set(on, atOnce || calm));
}

// ---------- the crate and its records ----------
// Two boxes: 12" albums, and 7" singles. A box and everything in it is drawn at the album size, then
// scaled by `scale`. position is the record we're on (fractions = mid-flick), on its way to target.
const newBox = (kind, slots, scale, name) => ({ kind, slots, scale, name, records: [], position: 0, target: 0,
                                                group: new THREE.Group(), goal: new THREE.Vector3(), front: 0, sign: null,
                                                stock: 0, next: null });  // stock: 1 full, 0 sunk out of sight; next: what to fill it with
const albums = newBox('albums', 25, 1, 'ALBUMS'), songs = newBox('songs', 50, .58, 'SONGS');
const shelf = [albums, songs];  // the ones on the unit, which follow the year
// The ones in the cabinet, each behind its own door (bay). They are stocked when it is opened, and don't follow the year.
// says: the line under the title; facts: what stands on the back of a sleeve; empty: what to say with nothing in it
const forgotten = Object.assign(newBox('forgotten', 25, .95, 'FORGOTTEN'), {
  bay: 0, door: 'forgotten', heading: 'Records you have forgotten', empty: 'Nothing here: you have played all your favourites this year',
  says: record => `${record.artist} · ${plays(record)}, last played ${record.last_played}`,
  facts: record => [[0, plays(record), 'since you first heard it'], [1, record.last_played, 'last played'], [2, record.first_played, 'first played']],
});
const today = Object.assign(newBox('today', 16, .7, 'ON THIS DAY'), {
  bay: 1, door: 'today', heading: 'On this day', empty: 'No plays on this date in other years',
  says: record => `${record.artist} · ${dayOf(record)} · ${times(record)} that day, of ${count(record.streams, 'stream')}`,
  facts: record => [[0, dayOf(record), 'your song of the day'], [1, times(record), 'that day'], [2, record.first_played, 'first played']],
});
const times = record => (record.plays === 1 ? 'once' : `${record.plays.toLocaleString('en-GB')} times`);
const dayOf = record => `${new Date(`${today.day}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })} ${record.year}`;
const hidden = [forgotten, today];
const card = Object.assign(newBox('card', 1, .7, ''), { bay: 2, door: 'card' });  // no box: only the single a card in the catalogue is playing
const boxes = [...shelf, ...hidden, card];
let onShelf = albums, active = albums;  // the box you are using; onShelf: the one to come back to from the cabinet
// Whether there are records in front of you to flick through
const browsing = () => spot === 'records' || spot === 'cabinet' && active.bay === bay;
let records = [];  // everything: both boxes, and a record still out from a year we turned away from (`gone`)
let year = 'all';

function paintSign(which) {
  if (!which.sign) return;
  which.sign.map?.dispose();
  which.sign.map = drawn(1024, 256, (c, w, h) => {
    c.fillStyle = '#2a1406'; c.globalAlpha = .82; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '800 150px "Arial Narrow", Impact, sans-serif';
    const words = which.door ? which.name : `TOP ${which.records.length} ${which.name}`;
    c.fillText(year === 'all' || which.door ? words : `${words} ${year}`, w / 2, h / 2, w - 60);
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
  const record = { ...data, index, box: home, single: home === songs || home === today || home === card, color: new THREE.Color(0x5a3a26), light: SOFT_WHITE,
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
    record.light = strongColour(texture.image);
    edge.color.copy(record.color);
    if (!back.map) back.color.copy(record.color);
    record.picture = texture.image;
    paintDisc(record);  // if its disc is already out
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
  if (record.disc.children[0].material !== vinyl) record.disc.children[0].material.dispose();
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
  for (const which of shelf) {  // some were singles after all: put the right records in the box
    const here = which.next ?? which.records, right = lists[which.kind];
    if (here.length !== right.length || here.some((record, i) => record.title !== right[i].title || record.artist !== right[i].artist)) {
      which.next = right.map(data => ({ ...data, year }));
    }
  }
  for (const which of shelf) for (const data of lists[which.kind]) {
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

// Fill the box behind a door, the first time and again on another day
async function stockCabinet(which) {
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
  if (which.day === day || which.asking) return;
  which.asking = true;
  try {
    const response = await fetch(`/room/cabinet.json?door=${which.door}`);
    if (!response.ok) throw new Error(`status ${response.status}`);
    const { day: of, records: found } = await response.json();
    Object.assign(which, { day: of, next: found, stock: 0 });
  } catch (error) {
    console.warn(error);
    notice("Couldn't look in the cabinet. Check the app is still running.");
  }
  which.asking = false;
  describe();
}

let turnedTo = 0;  // goes up with every change of year, so only the last one counts
async function turnTo(wanted) {
  const mine = ++turnedTo;
  $('year').value = wanted;
  showYear();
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
    hangFrames(wanted).catch(console.warn);
    putBack();
    for (const which of shelf) which.next = lists[which.kind].map(data => ({ ...data, year: wanted }));
    if (lists.complete) return lists;
    ask('').then(full => { if (mine === turnedTo) fillIn(full); }).catch(console.warn);  // plain covers until then
    return lists;
  } catch (error) {
    if (mine !== turnedTo) return;
    $('year').value = year;
    showYear();
    if (!records.length) throw error;
    notice("Couldn't load that year. Check the app is still running.");
  }
}
const turnBy = by => {  // -1 is a year earlier, 1 a year later, with "All time" after the newest
  const { options, selectedIndex } = $('year');
  const next = options[selectedIndex - by];
  if (next) turnTo(next.value);
};

// The calendar on the wall shows the year the list has chosen; resize() hangs it
let calendar;
const showYear = () => calendar.show([...$('year').options].map(option => option.value).filter(value => value !== 'all'), $('year').value);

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
// Coloured vinyl: the same grooves on a pale disc, to be tinted
const paleGrooves = drawn(1024, 1024, (c, w) => {
  c.fillStyle = '#d2d2d2'; c.fillRect(0, 0, w, w);
  for (let r = w * .18; r < w * .49; r += 2.5) {
    c.strokeStyle = Math.random() < .5 ? `rgba(0,0,0,${.05 + Math.random() * .22})` : `rgba(255,255,255,${Math.random() * .3})`;
    c.beginPath(); c.arc(w / 2, w / 2, r, 0, 7); c.stroke();
  }
});
// The record's disc in the strongest colour of its cover; plain black for a cover with hardly any
function vinylFor(record) {
  if (!record.picture || record.light.equals(SOFT_WHITE)) return vinyl;
  const color = record.light.clone().multiplyScalar(.6);
  return new THREE.MeshStandardMaterial({ map: paleGrooves, color, roughness: .28, metalness: .2,
                                          emissive: color, emissiveMap: paleGrooves, emissiveIntensity: .28 });
}
const discShape = new THREE.CylinderGeometry(DISC, DISC, .016, 96).rotateX(Math.PI / 2);  // faces +z, like a sleeve
const labelShape = new THREE.CylinderGeometry(SLEEVE * .16, SLEEVE * .16, .02, 48).rotateX(Math.PI / 2);
const bigLabelShape = new THREE.CylinderGeometry(SLEEVE * .23, SLEEVE * .23, .02, 48).rotateX(Math.PI / 2);  // a 7" has a big one
const holeShape = new THREE.CylinderGeometry(SLEEVE * .012, SLEEVE * .012, .024, 16).rotateX(Math.PI / 2);
const holeMaterial = new THREE.MeshBasicMaterial({ color: 0x050505 });

// The paper label: the cover, a little larger than the label so its edges are cut off (the user's choice).
// Without one, the names on the cover's colour.
const labelTexture = record => drawn(512, 512, (c, w) => {
  c.fillStyle = `#${record.color.getHexString()}`; c.fillRect(0, 0, w, w);
  if (record.picture) {
    const side = w * 1.06;
    c.imageSmoothingQuality = 'high';
    c.drawImage(record.picture, (w - side) / 2, (w - side) / 2, side, side);
    return;
  }
  c.scale(2, 2); w /= 2;
  const { r, g, b } = record.color;
  c.fillStyle = c.strokeStyle = r * .3 + g * .6 + b * .1 > .25 ? '#1a100a' : '#f3e6d2';
  c.textAlign = 'center'; c.textBaseline = 'top';
  write(c, record.title, w / 2, 48, 150, 22, 700, 2);
  write(c, record.artist, w / 2, 164, 170, 17, 400, 2);
  c.globalAlpha = .4; c.lineWidth = 3;
  c.beginPath(); c.arc(w / 2, w / 2, w * .45, 0, 7); c.stroke();
});

function paintDisc(record) {
  if (!record.disc) return;
  const [disc, { material: [, label] }] = record.disc.children;
  if (disc.material !== vinyl) disc.material.dispose();
  disc.material = vinylFor(record);
  label.map?.dispose();
  label.map = labelTexture(record);
}

function giveDisc(record) {
  if (record.disc) return;
  record.disc = new THREE.Group();
  const label = new THREE.MeshBasicMaterial({ map: labelTexture(record) });
  const side = new THREE.MeshBasicMaterial({ color: record.color });
  record.disc.add(new THREE.Mesh(discShape, vinylFor(record)), new THREE.Mesh(record.single ? bigLabelShape : labelShape, [side, label, label]),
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
  const felt = drawn(512, 512, (c, w) => {  // white, but no brighter: the lamp is right above it
    c.fillStyle = '#c3beb6'; c.fillRect(0, 0, w, w);
    for (let i = 0; i < 26000; i++) { c.fillStyle = i % 2 ? 'rgba(255,252,245,.16)' : 'rgba(70,60,50,.13)'; c.fillRect(Math.random() * w, Math.random() * w, 1 + Math.random() * 3, 1); }
  });
  box(4.5, .4, 3.6, 0, .28, 0, shell, deck);
  for (const x of [-1.9, 1.9]) for (const z of [-1.45, 1.45]) round(.18, .1, x, .05, z, black);
  round(1.58, .1, PLATTER.x, .53, PLATTER.z, metal);
  round(1.54, .02, PLATTER.x, .6, PLATTER.z, new THREE.MeshStandardMaterial({ map: felt, roughness: 1 }));  // the slipmat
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
// Late in the evening everything is a little darker
const evening = new THREE.Mesh(dim.geometry, dim.material.clone());
evening.material.depthTest = false;
evening.renderOrder = 6;
evening.position.z = -5.4;
camera.add(evening);

// ---------- state ----------
// Each record: held (0 in the crate, 1 in your hands), deck (0 to 1: on its way to the turntable, then on it)
const FLICK_HINT = $('hint').textContent;
const current = () => active.records[clamp(Math.round(active.target), 0, active.records.length - 1)];
const inHand = () => records.find(record => record.heldWanted && !record.deckWanted);
const onDeck = () => records.find(record => record.deckWanted);
const needleDown = () => onDeck()?.deck === 1 && arm.on === 1;

const listeningIn = when => `Your listening, ${when === 'all' ? 'all time' : when}`;
let outside;  // the window and its sky
let cat;
let globe, pouring = true;  // the drinks cabinet, and whether it opens while you are at it
const PLACES = {  // what to say away from the records
  door: ['The record room', 'Your top albums and songs are on the left'],
  bar: ['The bar', 'Click the jukebox or your awards to go over to them.'],
  chair: ['', 'Drag to look around. Click a lamp or candle to switch it, or the records to get up.'],
  get globe() { return ['The whisky globe', `Click it to ${pouring ? 'close' : 'open'} it, or anywhere else to go back`]; },
  get cabinet() { return bay === 2 ? ['The card index', 'Every song you have played'] : ['The fuse box', 'Click a switch, or anywhere else to go back up']; },
  get cat() { return ['The cat', cat.awake ? 'Hello. Click anywhere else to go back.' : 'Click it to wake it, or anywhere else to go back']; },
  get window() { return [outside.title, 'Click anywhere else to go back']; },
  get frames() { return [listeningIn(frames?.year ?? 'all'), 'Click anywhere else to go back']; },
};
const pauseWord = () => (player.ended ? 'Play again' : player.playing ? 'Pause' : 'Play');
const count = (n, thing) => `${n.toLocaleString('en-GB')} ${thing}${n === 1 ? '' : 's'}`;
function describeJukebox() {
  const list = jukebox.current;
  if (!list) message('The jukebox', NO_PLAYLISTS[jukebox.status]);
  else message(list.name, [list.songs === null ? '' : count(list.songs, 'song'), list.owner && `by ${list.owner}`,
                           `${list.index + 1} of ${jukebox.playlists.length}`].filter(Boolean).join(' · '));
  if (list) jukebox.say(list.name, list.songs === null ? '' : count(list.songs, 'song'));
  $('juke').hidden = !list;
  if (!list) return;
  $('juke-previous').disabled = list.index === 0;
  $('juke-next').disabled = list.index === jukebox.playlists.length - 1;
  $('juke-spotify').href = list.link;
  $('juke-play').textContent = list === jukebox.playing ? pauseWord() : 'Play';
  $('juke-shuffle').setAttribute('aria-pressed', player.shuffle);
}

function describe() {
  // (Spotify tells us the song a moment after it starts; until then, and whenever it is quiet, the strip is dark)
  const singing = jukebox.playing && player.playing && player.song;
  jukebox.light(singing ? `Now Playing: ${[player.artist, player.song].filter(Boolean).join(' - ')}` : '');
  const here = spot === 'cabinet' && hidden.find(which => which.bay === bay);
  active = here && here.records.length ? here : onShelf;
  if (!current()) return;
  document.body.dataset.spot = spot;
  document.body.dataset.bay = spot === 'cabinet' ? bay : '';
  [...$('doors').children].forEach((button, i) => button.setAttribute('aria-pressed', i === bay));
  cabinet.slide(spot === 'cabinet' && bay === 2);
  document.body.classList.toggle('browsing', browsing());
  $('place').value = $('place').querySelector(`[value=${spot}]`) ? spot : 'bar';  // at the bar, which only the way round goes to, and in the cabinet, which is reached from the records, that is "Go to…"
  const record = current(), hand = inHand(), playing = onDeck();
  describeJukebox();
  if (here) message(...(active === here ? [record.title, here.says(record) + (record === playing ? ' · on the turntable' : '')]
    : [here.heading, here.day && !here.next ? here.empty : '']));
  else if (PLACES[spot]) message(...PLACES[spot]);
  else if (spot === 'records') message(record.title, `${record.artist} · number ${record.rank}${record.year === 'all' ? '' : ` in ${record.year}`} · ${plays(record)}${record === playing ? ' · on the turntable' : ''}`);
  $('previous').disabled = record.index === 0;
  $('next').disabled = record.index === active.records.length - 1;
  for (const { kind } of shelf) $(kind).setAttribute('aria-pressed', kind === active.kind);
  $('pull').textContent = hand ? 'Put back' : record === playing ? 'Take off' : 'Pull out';
  $('play').hidden = $('flip').hidden = !hand;
  $('from').hidden = !(hand?.flipped && hand.tracks?.length);
  $('spotify').hidden = !((hand || record === playing) && record.link);
  if (record.link) $('spotify').href = record.link;
  $('hint').textContent = spot === 'door' ? `Click the records to walk over to them, or the armchair to sit down.${frames ? ' Your awards are by the bar.' : ''} The jukebox in the far corner has your playlists.`
    : spot === 'jukebox' ? (jukebox.current ? 'Scroll, drag or use the arrow keys to flick through your playlists. Click the one in the middle to play it.' : '') : !browsing() ? '' : hand ? hand.flipped && hand.tracks?.length
    ? 'Click a track to play from there. Click anywhere else on the sleeve to flip it back.'
    : 'Click the record to flip it over, or the turntable to play it. Click anywhere else to put it back.' : here ? 'Scroll, drag or use the up and down arrow keys to flick. Click a record to pull it out, another door to open that one, or outside to go back up.' : FLICK_HINT;
  $('deck').hidden = !playing && !jukebox.playing;
  $('take-off').textContent = playing ? 'Take off' : 'Stop';
  if (!playing && jukebox.playing) {
    const { name } = jukebox.playing;
    $('deck-title').textContent = player.song || name;
    $('deck-artist').textContent = player.song ? `${player.artist} · ${name}` : 'On the jukebox';
    $('back-track').hidden = $('skip').hidden = !player.canSkip;
    $('pause').textContent = pauseWord();
    $('pause').disabled = false;
  }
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
  if (which === active || which.door || !which.records.length) return;
  active.target = Math.round(active.target);
  putBack();
  active = onShelf = which;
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
  stopPlaylist();
  player.prepare();
  record.deckWanted = true;
  record.flipped = false;
  record.from = from;
  player.cue(record.tracks, from);
  if (spot === 'cabinet') go('records'); else describe();  // up with it, to see it go on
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
  else if (jukebox.playing) {
    player.prepare();
    if (player.ended || !player.toggle()) startPlaylist(jukebox.playing);
  }
  else if (onDeck() && (needleDown() || player.ended)) {
    player.prepare();
    if (player.ended) { player.stop(); onDeck().from = 0; }  // the arm goes back over and starts it again
    else if (!player.toggle()) player.start(onDeck(), onDeck().from);
  }
}
player.hush = chatter.hush;
player.changed = () => { if (records.length) describe(); };

// ---------- movement ----------
const home = new THREE.Vector3(), above = new THREE.Vector3(), held = new THREE.Vector3();
const homeTurn = new THREE.Quaternion(), heldTurn = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0);
let heldScale = 1, heldRise = 0;
const HELD_DISTANCE = 5;

const shown = { position: new THREE.Vector3(), turn: new THREE.Quaternion() };  // where the sleeve stands while its record plays
const Z = new THREE.Vector3(0, 0, 1), flat = new THREE.Quaternion().setFromAxisAngle(X, -Math.PI / 2);
const landing = new THREE.Vector3(), spun = new THREE.Quaternion();

function place(record) {
  const { position, scale, front, group } = record.box;
  const flicked = smooth(clamp(position - record.index));
  const lean = mix(LEAN_BACK, LEAN_FORWARD, flicked);
  const lift = LIFT * smooth(clamp(1 - Math.abs(position - record.index)));
  homeTurn.setFromAxisAngle(X, lean);
  home.set(0, SLEEVE / 2 + lift, 0).applyQuaternion(homeTurn);
  home.y += .1; home.z += front - record.index * SPACING;
  home.multiplyScalar(scale).add(group.position);
  if (!record.box.door) home.y -= 4.4 * scale * (record.gone ? 1 : 1 - smooth(record.box.stock));  // sunk under the bar while restocking

  const { pivot, sleeve } = record;
  pivot.visible = !record.box.door || record.box.shown || record.held > 0 || record.deck > 0;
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
    if (record.box.door) above.set(mix(home.x, landing.x, .5), 1.5, cabinet.group.position.z + 4.5);  // round the front of the unit, not through its top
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

// ---------- where you are ----------
// Fixed places to be, and a glide between them. Each gives the camera a position, a direction, a field of view
// and how far the haze starts and ends.
const LOOK = new THREE.Object3D();  // only used to work out directions
const lookFrom = (x, y, z, atX, atY, atZ) => {
  LOOK.position.set(x, y, z);
  LOOK.up.set(0, 1, 0);
  const m = new THREE.Matrix4().lookAt(LOOK.position, new THREE.Vector3(atX, atY, atZ), LOOK.up);
  return { position: LOOK.position.clone(), turn: new THREE.Quaternion().setFromRotationMatrix(m), aim: new THREE.Vector3(atX, atY, atZ) };
};
const RECORDS_VIEW = 35;  // the field of view at the records: everything there is sized for it
const spots = {
  door() {
    const wide = camera.aspect > 1.1, drift = calm ? 0 : 1;
    return { ...lookFrom(-30.5 + sway.x * .5 * drift, 8 - sway.y * .3 * drift, 21 + sway.x * .5 * drift, wide ? 9 : 4, -1, wide ? 6 : 3.5),
             view: wide ? 46 : 58, near: 44, far: 130 };
  },
  chair() {
    const drift = calm ? 0 : listening.amount, { time } = listening;
    const across = armchair.facing + .18 + looking.across + Math.sin(time * .07) * .16 * drift;
    const up = -.06 + looking.up + Math.sin(time * .045) * .035 * drift;
    const x = -12.7, y = 4.2, z = 12.4;  // sitting down
    const wide = THREE.MathUtils.radToDeg(2 * Math.atan(.95 / camera.aspect));  // from the cover that is playing to the awards
    return { ...lookFrom(x, y, z, x + Math.sin(across) * Math.cos(up), y + Math.sin(up), z + Math.cos(across) * Math.cos(up)), aim: null,  // nothing in particular to look at
             view: clamp(wide, 56, 74), near: 34, far: 110 };
  },
  frames() {
    const { x, y, z, w, h } = FRAMES, view = 40, tan = 2 * Math.tan(THREE.MathUtils.degToRad(view / 2));
    const back = Math.max(h / .7 / tan, w * 1.06 / (tan * camera.aspect)), drift = calm ? 0 : 1;
    const down = y - back * tan * .07;  // a little low, so the words at the bottom of the screen don't cover them
    return { ...lookFrom(x - back, down - sway.y * .3 * drift, z + sway.x * .5 * drift, x, down, z), view, near: back + 14, far: back + 70 };
  },
  window() {
    const { x, y, w, h } = WINDOW, view = 40, tan = 2 * Math.tan(THREE.MathUtils.degToRad(view / 2));
    const back = Math.min(29, Math.max(h * 1.4 / tan, w * 1.2 / (tan * camera.aspect))), drift = calm ? 0 : 1;
    const down = y - back * tan * .06;  // as for the frames
    return { ...lookFrom(x - sway.x * .8 * drift, down - sway.y * .4 * drift, ROOM.right - back, x, down, ROOM.right), view, near: back + 14, far: back + 70 };
  },
  bar() {  // only on the way round when the room is left alone
    const drift = calm ? 0 : 1;
    return { ...lookFrom(5 + sway.x * .3 * drift, 5.5 - sway.y * .3 * drift, 13.5 + sway.x * 1.2 * drift, ROOM.bar, 4.6, 13),
             view: camera.aspect > 1.1 ? 46 : 62, near: 40, far: 110 };
  },
  globe() {
    const { x, y, z } = GLOBE, view = 44, tan = 2 * Math.tan(THREE.MathUtils.degToRad(view / 2)), drift = calm ? 0 : 1;
    const back = Math.max(13.2, 8.8 / (tan * camera.aspect));
    return { ...lookFrom(x + 1.2 + sway.x * .7 * drift, y + 5.6 - sway.y * .4 * drift, z + back, x, y + .5, z), view, near: back + 20, far: back + 80 };
  },
  cabinet() {
    const { x, z } = cabinet.group.position, at = x + CABINET.middle(bay), drift = calm ? 0 : 1;
    const tall = Math.max(7.6, 5 / camera.aspect), back = Math.min(tall / .69, 14.8 - z);  // tall: how much to see; never so far back that the small table is in the way
    const tan = tall / back, view = THREE.MathUtils.radToDeg(2 * Math.atan(tan / 2)), down = -3.5 - back * tan * .08;  // clear of the words
    return { ...lookFrom(at + sway.x * .5 * drift, -1 - sway.y * .3 * drift, z + back, at, down, z - 1.5), view, near: back + 16, far: back + 70 };
  },
  cat() {
    const { x, y, z } = CAT, view = 34, tan = 2 * Math.tan(THREE.MathUtils.degToRad(view / 2)), drift = calm ? 0 : 1;
    const back = Math.max(8.6, 5.2 / (tan * camera.aspect)), down = y + .75 - back * tan * .08;  // clear of the words
    return { ...lookFrom(x - back, y + back * .3 - sway.y * .25 * drift, z - 1.4 + sway.x * .6 * drift, x, down, z), view, near: back + 20, far: back + 80 };
  },
  jukebox() {
    const view = 36, tan = 2 * Math.tan(THREE.MathUtils.degToRad(view / 2)), face = JUKEBOX.x - JUKEBOX.deep / 2;
    const back = Math.max(14.5, JUKEBOX.wide * 1.1 / (tan * camera.aspect)), drift = calm ? 0 : 1;
    const middle = ROOM.floor + JUKEBOX.window - back * tan * .09;  // the covers a little above the middle, clear of the words
    return { ...lookFrom(face - back, 2.8 - sway.y * .3 * drift, JUKEBOX.z + sway.x * .5 * drift, face, middle, JUKEBOX.z),
             view, near: back + 14, far: back + 70 };
  },
  records() {
    const around = calm ? 0 : sway.x * .12, up = .5 - (calm ? 0 : sway.y * .04);
    return { ...lookFrom(focus.x + Math.sin(around) * Math.cos(up) * distance, focus.y + Math.sin(up) * distance,
                         focus.z + Math.cos(around) * Math.cos(up) * distance, focus.x, focus.y, focus.z),
             view: RECORDS_VIEW, near: distance + 14, far: distance + 60 };
  },
};
let spot = 'door', cameFrom = 'door';  // cameFrom: where you were before the frames, the jukebox, the window, the globe, the cat or the cabinet
const SIDE_TRIPS = ['frames', 'jukebox', 'window', 'globe', 'cat', 'cabinet'];
// Where you look from the armchair, in radians left/right and up/down of straight ahead, on its way to `to`
const looking = { across: 0, up: 0, to: { across: 0, up: 0 } };
function lookAround(across, up) {
  looking.to.across = clamp(looking.to.across + across, -1.15, 1.15);
  looking.to.up = clamp(looking.to.up + up, -.45, .4);
}
// from: the view you left, with the point it was looking at (aim) if there was one
const glide = { from: null, done: 1, seconds: 1 };
const gentle = x => x * x * x * (x * (6 * x - 15) + 10);  // starts and stops more softly than smooth()
const angles = turn => new THREE.Euler().setFromQuaternion(turn, 'YXZ');  // y: left/right, x: up/down
const facing = (position, aim) => lookFrom(position.x, position.y, position.z, aim.x, aim.y, aim.z).turn;
function turnBetween(from, to, t) {  // the head stays level all the way
  const a = angles(from), b = angles(to);
  const across = Math.atan2(Math.sin(b.y - a.y), Math.cos(b.y - a.y));  // the short way round
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(mix(a.x, b.x, t), a.y + across * t, 0, 'YXZ'));
}

function go(place) {
  if (place === spot) return;
  putBack();
  if (place === 'cabinet') look(bay);
  if (SIDE_TRIPS.includes(place) && !SIDE_TRIPS.includes(spot)) cameFrom = spot;
  if (place === 'jukebox' && !jukebox.playlists.length) fillJukebox();
  const aim = glide.done === 1 ? spots[spot]().aim : null;
  spot = place;
  if (place === 'globe') pouring = true;
  if (place === 'chair') Object.assign(looking, { across: 0, up: 0, to: { across: 0, up: 0 } });
  startGlide(Math.min(3.6, 2.4 + .7 * camera.quaternion.angleTo(spots[spot]().turn)), aim);  // longer for a bigger turn
  describe();
}
// Open a door of the cabinet and go to it, from anywhere or from another door
// Play the song on a card: a single made for it goes on the turntable, and is gone once it is taken off
async function playCard(data) {
  if (onDeck()?.uri === data.uri) { go('records'); return; }  // it is on already
  card.next = [{ ...data, year: 'all' }];
  restock(card);
  const [record] = card.records;
  Object.assign(record, { held: .01, heldWanted: true, gone: true });
  giveDisc(record);
  putOn();
  const response = await fetch(`/room/cover.json?uri=${encodeURIComponent(data.uri)}`).catch(() => null);
  const { cover = null } = response?.ok ? await response.json() : {};
  if (cover && !record.thrownAway) { record.cover = cover; loadCover(record); sharpen(record); }
}

// The card catalogue: cards for what you type, once you stop for a moment
let asked = 0;
async function lookUp() {
  const mine = ++asked, words = $('look-up').value.trim();
  await new Promise(resolve => setTimeout(resolve, 220));
  if (mine !== asked) return;
  let found = [];
  if (words) {
    try {
      const response = await fetch(`/room/cards.json?q=${encodeURIComponent(words)}`);
      if (!response.ok) throw new Error(`status ${response.status}`);
      found = await response.json();
    } catch (error) {
      console.warn(error);
      if (mine === asked) notice("Couldn't look that up. Check the app is still running.");
      return;
    }
    if (mine !== asked) return;
  }
  $('found').replaceChildren(...found.map(data => {
    const make = (tag, textContent, more = {}) => Object.assign(document.createElement(tag), { textContent, ...more });
    const line = make('li', ''), does = make('div', '');
    if (data.uri) {
      does.append(make('button', 'Play', { onclick: () => playCard(data), ariaLabel: `Play ${data.title}` }),
                  make('a', 'Spotify', { className: 'button', href: data.link, target: '_blank', rel: 'noopener', ariaLabel: `${data.title} on Spotify` }));
    }
    line.append(make('strong', data.title), make('span', data.artist), make('span', `First played ${data.first_played} · ${plays(data)}`), does);
    return line;
  }));
  if (words && !found.length) $('found').append(Object.assign(document.createElement('li'), { textContent: 'No card for that. Try fewer words.' }));
  $('found').scrollTop = 0;
  $('found-count').textContent = words ? count(found.length, 'card') : '';
}

function look(which) {
  const inside = hidden.find(each => each.bay === which);
  if (inside) stockCabinet(inside);
}
function goToBay(which) {
  if (spot === 'cabinet' && which !== bay) {
    putBack();
    look(which);
    $('look-up').blur();
    const { aim } = spots.cabinet();
    bay = which;
    startGlide(1.3, aim);
    describe();
  } else { if (spot !== 'cabinet') bay = which; go('cabinet'); }
}
function startGlide(seconds, aim = null) {  // from where the view is now
  glide.from = { aim, position: camera.position.clone(), turn: camera.quaternion.clone(), view: camera.fov, near: scene.fog.near, far: scene.fog.far };
  glide.done = calm ? 1 : 0;
  glide.seconds = seconds;
  if (spot === 'cabinet' && bay === 2 && matchMedia('(pointer: fine)').matches) setTimeout(() => { if (spot === 'cabinet' && bay === 2) $('look-up').focus(); }, 400);
}

// ---------- just listening ----------
// Sit still in the armchair while a record plays, or leave the room alone for a minute anywhere, and the buttons
// fade, the lights go down a little and the view drifts, moving on to another spot now and then. None of it
// follows the music (Spotify's rules). Anything you do brings the buttons back, wherever the view has got to.
const STILL = 6, LEFT_ALONE = 60;              // seconds before it starts: in the armchair with a record on, and otherwise
const TOUR = ['chair', 'window', 'bar', 'records'], STAY = 40, STAY_WITH_MUSIC = 120, STROLL = 9;  // seconds at each (the first one longer in the armchair with music), and between them
const listening = { on: false, amount: 0, time: 0, move: 0, strolling: false, since: performance.now(), lock: null };  // amount: 0 to 1, eased; time: drifting; move: when to move on
const settledIn = () => spot === 'chair' && player.playing && !player.ended;

function canFade() {
  const { activeElement } = document;
  return records.length > 0 && !inHand() && (glide.done === 1 || listening.strolling) && $('notice').hidden
    && !(activeElement?.matches('button, a, select, input') && activeElement.matches(':focus-visible'));
}

function justListen(on) {
  listening.on = on;
  document.body.classList.toggle('listening', on);
  if (on) { listening.time = 0; listening.move = settledIn() ? STAY_WITH_MUSIC : STAY; keepAwake(); } else { listening.lock?.release().catch(() => {}); listening.lock = null; }
}

async function keepAwake() {  // where the browser can; it lets go by itself whenever the tab is hidden
  if (!navigator.wakeLock || document.hidden) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!listening.on || (listening.lock && !listening.lock.released)) lock.release().catch(() => {});
    else listening.lock = lock;
  } catch { /* low battery, or not allowed: the screen just sleeps as usual */ }
}

function stirred() {
  listening.since = performance.now();
  if (!listening.on) return;
  justListen(false);
  if (listening.strolling && glide.done < 1) startGlide(1.4);  // on the way somewhere: get there now
  listening.strolling = false;
}

function strollOn() {
  go(TOUR[(TOUR.indexOf(spot) + 1) % TOUR.length]);
  glide.seconds = STROLL;
  listening.strolling = true;
  listening.move = listening.time + STROLL + STAY;
}

function settleDown(dt, now) {
  if (!canFade()) stirred();
  else if (!listening.on && now - listening.since > (settledIn() ? STILL : LEFT_ALONE) * 1000) justListen(true);
  const wanted = listening.on ? 1 : 0;
  listening.amount += (wanted - listening.amount) * (1 - Math.exp(-dt / (listening.on ? 2.5 : .5)));
  if (!listening.on) return;
  listening.time += dt;
  if (glide.done === 1) listening.strolling = false;
  if (!calm && listening.time > listening.move) strollOn();
}

function watchForStirring() {
  let x, y;
  addEventListener('pointermove', e => {  // browsers also send these when only the page moved
    if (e.clientX !== x || e.clientY !== y) stirred();
    x = e.clientX; y = e.clientY;
  }, true);
  addEventListener('pointerdown', e => {  // a tap that brings the buttons back does nothing else
    if (listening.on) {
      e.stopPropagation();
      document.body.classList.add('waking');
      setTimeout(() => document.body.classList.remove('waking'), 500);
    }
    stirred();
  }, true);
  addEventListener('keydown', e => {
    if (listening.on && e.key === 'Escape') e.stopPropagation();  // only stops listening; the next one gets up
    stirred();
  }, true);
  for (const type of ['wheel', 'focusin']) addEventListener(type, stirred, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (listening.on) keepAwake(); });
}

// ---------- your awards ----------
let frames = null;  // on the wall by the bar once their numbers arrive; without them the room is the same
// The awards of a year, or of all time. The old ones stay up until these and their pictures are here.
async function hangFrames(wanted) {
  const response = await fetch(`/room/achievements.json?year=${wanted}`);
  const found = response.ok ? await response.json() : null;
  if (!found || year !== wanted) return;
  const fetched = found.top.filter(item => item.picture).map(item => new Promise(done => {
    const picture = new Image();
    picture.crossOrigin = 'anonymous';
    picture.onload = picture.onerror = done;
    picture.src = item.picture;
  }));
  await Promise.race([Promise.all(fetched), new Promise(done => setTimeout(done, 3000))]);
  if (year !== wanted) return;
  frames?.takeDown();
  frames = buildFrames({ THREE, scene, drawn, write }, found, wanted);
  house.dims(frames.group);
  $('awards').setAttribute('aria-label', listeningIn(wanted));
  $('awards').replaceChildren(...frames.words.map(words => Object.assign(document.createElement('li'), { textContent: words })));
  $('to-frames').hidden = $('to-frames').disabled = false;
  describe();
}

// ---------- incense ----------
// One stick by the candles (resize() says where) and one on the bar, both clear of every cover from wherever you are
let incense = [];
function lightIncense() {
  incense = [{ size: .62 }, { size: 1.35, body: 2.4 }].map((look, seed) => buildIncense({ THREE, scene, glow, seed, ...look }));
  for (const { smoke } of incense) house.paint(smoke);
  incense[1].group.position.set(26, ROOM.floor + 10.5, 16.3);
  incense.forEach(({ tip }, i) => flickering.push({ glow: tip, base: .6, depth: .35, seed: 3 + i * 5 }));
}

// ---------- lights in the album's colour ----------
let shine, wallColour = null;
function lightUp(dt) {
  const record = onDeck();
  if (!record) wallColour = null;
  else if (record.deck === 1) wallColour = record.light;  // until it is down, the last one's colour stays
  shine(dt, wallColour);
  jukebox.glow(dt, jukebox.playing && player.cover ? songColour(player.cover) : null);
}

// The colour of a playlist's song, from the address of its cover. While that loads, the last song's.
const songLight = { cover: '', colour: null };
function songColour(cover) {
  if (songLight.cover !== cover) {
    songLight.cover = cover;
    const done = colour => { if (songLight.cover === cover) songLight.colour = colour; }, picture = new Image();
    picture.crossOrigin = 'anonymous';
    picture.onload = () => done(strongColour(picture));
    picture.onerror = () => done(null);  // the usual lights
    picture.src = cover;
  }
  return songLight.colour;
}

// ---------- the jukebox ----------
const NO_PLAYLISTS = {
  loading: 'Fetching your playlists…',
  connected: 'There are no playlists in your Spotify library yet.',
  disconnected: 'Press Connect Spotify at the top to fill it with your playlists.',
  unavailable: 'No Spotify app is set up, so it has no playlists.',
  refused: "Spotify wouldn't show your playlists. Press Connect Spotify to log in again.",
  elsewhere: 'It only shows playlists on the computer running the app.',
  offline: "Couldn't fetch your playlists. Walk away and come back to try again.",
};
let jukebox;
async function fillJukebox() {  // asked again on the next visit unless it worked
  if (jukebox.status === 'loading') return;
  jukebox.status = 'loading';
  let answer;
  try {
    const response = await fetch('/room/playlists.json');
    answer = response.ok ? await response.json() : { status: response.status === 403 ? 'elsewhere' : 'offline' };
  } catch { answer = { status: 'offline' }; }
  jukebox.status = answer.status;
  if (answer.status === 'refused') $('connect').hidden = false;
  jukebox.show(answer.playlists ?? []);
  describe();
}
function turnJukebox(to) {
  jukebox.target = clamp(to, 0, Math.max(0, jukebox.playlists.length - 1));
  describe();
}

// One thing plays at a time: a playlist takes the record off, and a record stops the playlist (putOn)
function startPlaylist(list) {
  if (list.songs === 0) { notice("This playlist is empty, so there's nothing to play."); return; }
  takeOff();
  stopPlaylist();
  player.prepare();
  jukebox.playing = list;
  player.start({ uri: list.uri, songs: list.songs, list: true });
}
function stopPlaylist() {
  if (!jukebox.playing) return;
  jukebox.playing = null;
  player.stop();
}
function playCurrentList() {  // the one in the middle: start it, or pause it if it is already on
  const list = jukebox.current;
  if (!list) return;
  if (list === jukebox.playing) playOrPause(); else startPlaylist(list);
}
function stopMusic() { if (jukebox.playing) stopPlaylist(); else takeOff(); }

const pointer = { x: 0, y: 0 }, sway = { x: 0, y: 0 };
let distance = 10;
const focus = new THREE.Vector3();

function resize() {
  const width = innerWidth, height = innerHeight;
  // as sharp as the screen, up to about 2.4 million pixels, so a full-screen window stays smooth
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.max(1, Math.sqrt(2.4e6 / (width * height)))));
  renderer.setSize(width, height);
  camera.aspect = width / height;
  const tan = Math.tan(THREE.MathUtils.degToRad(RECORDS_VIEW / 2));
  const wide = camera.aspect > 1.1;  // turntable beside the crate; on a narrow screen, in front of it
  if (wide) {
    distance = Math.max(11.8, 12.7 / (2 * tan * camera.aspect) + 1);
    focus.set(1.8, 1.9, .2);
    // left to right: the sleeve on its stand, the turntable, the singles, the albums, so nothing
    // stands between the armchair and the cover that is playing
    shown.position.set(-3.05, .5, -1.3);  // its bottom edge
    stand.position.set(-3.05, .25, -1.25);
    deck.position.set(-1.15, 0, 1.1);
    songs.goal.set(2.4, 0, .27);
    albums.goal.set(5.35, 0, 0);
    calendar.group.position.set(2.5, 3.4, WALL_Z + .55);
    calendar.group.scale.setScalar(.88);
    incense[0].group.position.set(-5.7, 0, -2.9);
  } else {
    incense[0].group.position.set(2.5, 0, -2.9);
    distance = Math.max(18.5, 4.9 / (2 * tan * camera.aspect) + 2);
    focus.set(0, -.1, 1);
    albums.goal.set(onShelf === albums ? 0 : -4.7, 0, 0);
    songs.goal.set(onShelf === songs ? 0 : 4.7, 0, .8);
    deck.position.set(0, 0, 4.3);
    shown.position.set(0, 1.5, WALL_Z + .75);
    stand.position.set(0, 1.25, WALL_Z + .5);
    calendar.group.position.set(0, 6.2, WALL_Z + .55);  // out of sight from the records: there the list does its job
    calendar.group.scale.setScalar(1);
  }
  stand.rotation.y = wide ? -.2 : 0;  // a little towards the armchair
  shown.turn.setFromEuler(new THREE.Euler(-.1, stand.rotation.y, 0, 'YXZ'));
  sideboard.scale.z = (wide ? 3.4 : 6.3) - ROOM.left;
  const front = sideboard.scale.z * .96, rest = (front - CABINET.deep) / sideboard.scale.z;
  cabinet.group.position.set(UNIT.x, 0, ROOM.left + front);
  for (const which of [...hidden, card]) {
    which.goal.copy(cabinet.group.position).add(cabinet.bays[which.bay].position);
    which.group.position.copy(which.goal);
  }
  sideboard.behind.scale.z = rest;
  sideboard.behind.position.z = rest / 2;
  const seen = 2 * tan * HELD_DISTANCE;                             // height in view where a record is held
  heldScale = Math.min(seen * .6, seen * camera.aspect * .9 / 1.43) / SLEEVE;
  heldRise = seen * .1;
  camera.updateProjectionMatrix();
}

function moveCamera(dt) {
  const ease = 1 - Math.exp(-4 * dt);
  const { amount, time } = listening;  // left alone, the view sways by itself instead of with the pointer
  sway.x += (mix(pointer.x, Math.sin(time * .11) * .9, amount) - sway.x) * ease;
  sway.y += (mix(pointer.y, Math.sin(time * .083) * .7, amount) - sway.y) * ease;
  const settle = 1 - Math.exp(-(calm ? 40 : 7) * dt);
  for (const way of ['across', 'up']) looking[way] += (looking.to[way] - looking[way]) * settle;
  const view = spots[spot]();
  if (glide.done < 1) {
    glide.done = Math.min(1, glide.done + dt / glide.seconds);
    const t = gentle(glide.done), { from } = glide;
    view.position.lerpVectors(from.position, view.position, t);
    // Turn to where you're going first and keep it in the middle on the way. Going somewhere with nothing
    // to look at (the armchair), keep your eyes on what you're leaving and turn away from it later.
    if (view.aim) view.turn = turnBetween(from.turn, facing(view.position, view.aim), gentle(clamp(glide.done / .75)));
    else view.turn = turnBetween(from.aim ? facing(view.position, from.aim) : from.turn, view.turn, gentle(clamp((glide.done - .25) / .75)));
    for (const each of ['view', 'near', 'far']) view[each] = mix(from[each], view[each], t);
  }
  camera.position.copy(view.position);
  camera.quaternion.copy(view.turn);
  scene.fog.near = view.near; scene.fog.far = view.far;
  if (camera.fov !== view.view) { camera.fov = view.view; camera.updateProjectionMatrix(); }
  camera.updateMatrixWorld();
}

let before = performance.now(), shadowsDrawn = false;
function frame(now) {
  const dt = Math.min((now - before) / 1000, .05);
  before = now;
  const ease = 1 - Math.exp(-(calm ? 40 : 11) * dt);
  let moving = advance(dt) || !shadowsDrawn;
  for (const which of [...hidden, card]) {
    const shown = cabinet.open(which.bay) > 0;
    if (which.shown !== shown) { which.shown = which.group.visible = shown; moving = true; }
  }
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
  settleDown(dt, now);
  jukebox.move(dt, calm ? 40 : 11);
  if (!calm) jukebox.scroll(dt);
  lightUp(dt);
  house.move(dt);
  driftWisps(dt);
  chatter.music(Boolean(onDeck() || jukebox.playing) && !player.ended);
  chatter.rain(outside.raining, spot === 'window');
  moveCamera(dt);
  // open: the one you are at, and one a record is on its way out of or back to
  cabinet.move(dt, which => spot === 'cabinet' && which === bay && (glide.done > .3 || cabinet.open(bay) > 0)
    || records.some(({ box: from, held: out, deck: trip }) => from.bay === which && (out > 0 || trip > 0 && trip < 1)), calm);
  globe.move(dt, pouring && spot === 'globe' && glide.done > .45, calm);
  cat.move(dt, camera, calm);
  const { title } = outside;
  outside.update(dt);
  if (spot === 'window' && title !== outside.title) describe();
  evening.material.opacity = .16 * outside.late;
  evening.visible = outside.late > 0;
  if (!calm) outside.drift(now / 1000, camera);
  for (const each of incense) each.drift(calm ? null : now / 1000, camera);
  for (const record of records) if (moving || record.held > 0 || record.deck > 0) place(record);
  if (moving) { renderer.shadowMap.needsUpdate = true; shadowsDrawn = records.length > 0; }
  dim.material.opacity = Math.max(.62 * smooth(Math.max(0, ...records.map(record => record.held * (1 - clamp(record.deck * 3))))),
                                  listening.amount > .01 ? .22 * listening.amount : 0);
  dim.material.depthTest = listening.amount <= .01;  // the lights go down on everything, near things too
  dim.visible = dim.material.opacity > 0;
  // a little towards you from wherever you are: round its flame, but the counter doesn't slice through it
  for (const { glow, flame } of candleGlows) glow.position.copy(camera.position).sub(flame).setLength(.75).add(flame);
  if (!calm) for (const { glow, light, base, depth, seed, off } of flickering) {
    if (off) continue;
    const t = now / 1000 + seed;
    const value = base * (1 - depth + depth * (Math.sin(t * 5.1) * .5 + Math.sin(t * 8.7 + seed) * .3 + Math.sin(t * 1.9) * .2));
    if (light) light.intensity = value; else glow.material.opacity = value;
  }
  renderer.render(scene, camera);
}

// ---------- mouse, touch and keyboard ----------
const ray = new THREE.Raycaster();
const TOUCHY = ['door', 'records', 'chair', 'bar'];  // where lamps and candles can be switched
const DOORED = ['door', 'chair', 'globe', 'cabinet'];  // where the cabinet's doors can be seen and opened
const EDGE = 1.6;  // how much of the front of the counter takes you down to the cabinet: not more, or a near miss of a record would
// What is under the pointer: { bay, leaf } a door of the cabinet or what is behind it, { switch } a lamp, candle or the neon sign, { record, track } (track: a line on its back, or -1), { box } a crate or the
// crate a record belongs to, { deck: true } the turntable and what is on it
function pick(event) {
  ray.setFromCamera(new THREE.Vector2(event.clientX / innerWidth * 2 - 1, 1 - event.clientY / innerHeight * 2), camera);
  const first = ray.intersectObjects([...(TOUCHY.includes(spot) && !inHand() ? switches.shapes : []), deck, calendar.group, outside.group, globe.group, ...cat.touch, sideboard, ...cabinet.seen, jukebox.group, ...(spot === 'door' ? [armchair.chair] : []), ...(frames ? [frames.group] : []), ...boxes.filter(({ door, shown }) => !door || shown).map(({ group }) => group), ...records.filter(({ pivot }) => pivot.visible).map(record => record.sleeve),
                                      ...records.filter(record => record.disc?.visible).map(record => record.disc)], true)[0];
  if (!first) return {};
  const hit = first.object;
  if (hit.userData.switch) return { switch: hit.userData.switch };
  let top = hit;
  while (top.parent && top.parent !== scene) top = top.parent;
  if (top === cabinet.group && DOORED.includes(spot)) return cabinet.hit(hit) ?? {};
  if (spot === 'jukebox' && top === jukebox.group) return { playlist: jukebox.hit(hit) };
  if (!browsing()) return { place: top === jukebox.group ? 'jukebox' : top === armchair.chair ? 'chair' : top === frames?.group ? 'frames' : top === outside.group ? 'window' : top === globe.group ? 'globe' : top === cat.group ? 'cat' : 'records' };
  if (spot === 'records' && !inHand() && (top === sideboard || top === cabinet.group) && first.point.z > cabinet.group.position.z - EDGE) {
    return { bay: clamp(Math.floor((first.point.x - cabinet.group.position.x) / CABINET.wide + CABINET.bays / 2), 0, CABINET.bays - 1) };  // the door under it
  }
  if ([sideboard, cabinet.group, jukebox.group, outside.group, globe.group, cat.group].includes(top)) return {};
  if (top === deck) return { deck: true };
  if (top === calendar.group) return { year: calendar.hit(hit, first.uv), calendar: true };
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
  const flicking = () => browsing() && !inHand(), flippingLists = () => spot === 'jukebox' && jukebox.playlists.length > 0;
  const cabinetPointer = under => (inHand() ? (inHand().flipped && under.track >= 0 ? 'pointer' : '') : under.record || under.box ? '' : under.bay >= 0 && under.bay !== bay ? 'pointer' : 'default');
  const reach = e => { const { box: under } = pick(e); if (under && !inHand()) use(under); };  // flick the box you're pointing at
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { y: e.clientY, x: e.clientX, from: 0, moved: false, across: 0, down: 0 };
  });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse') { pointer.x = e.clientX / innerWidth * 2 - 1; pointer.y = e.clientY / innerHeight * 2 - 1; }
    if (!drag) { canvas.style.cursor = spot === 'cabinet' && bay === 3 && pick(e).fuse ? 'pointer' : spot === 'cabinet' && browsing() ? cabinetPointer(pick(e)) : spot === 'jukebox' ? (pick(e).playlist ? 'pointer' : '') : spot !== 'records' ? ((pick(e).place || pick(e).switch) && (!['frames', 'window', 'cat', 'cabinet'].includes(spot) || pick(e).place === 'cat') || pick(e).bay >= 0 && (pick(e).bay !== bay || spot !== 'cabinet') ? 'pointer' : spot === 'chair' ? '' : 'default') : (inHand() ? inHand().flipped && pick(e).track >= 0 : pick(e).year || pick(e).switch || pick(e).bay >= 0) ? 'pointer' : ''; return; }
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) {
      drag.moved = true;
      if (flicking()) reach({ clientX: drag.x, clientY: drag.y });
      drag.from = spot === 'jukebox' ? jukebox.target : active.target;
    }
    if (drag.moved && spot === 'chair') {  // pull the room round
      canvas.classList.add('dragging');
      lookAround((e.clientX - drag.x - drag.across) * .0032, (e.clientY - drag.y - drag.down) * .0026);
      drag.across = e.clientX - drag.x; drag.down = e.clientY - drag.y;
    }
    if (drag.moved && flippingLists()) {  // pull to the left = next playlist
      canvas.classList.add('dragging');
      turnJukebox(drag.from - (e.clientX - drag.x) / 110);
    }
    if (drag.moved && flicking()) {  // pull towards you = next record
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
    if (moved) { if (flicking()) goTo(Math.round(active.target)); else if (flippingLists()) turnJukebox(Math.round(jukebox.target)); return; }
    if (e.type === 'pointercancel') return;
    const clicked = pick(e), hand = inHand();
    if (clicked.fuse && spot === 'cabinet' && bay === 3) { $(clicked.fuse).click(); return; }
    if (clicked.switch) { switches.toggle(clicked.switch); return; }
    const rummaging = spot === 'cabinet' && browsing() && (hand || clicked.record || clicked.box);
    if (!rummaging) {
      if (clicked.bay !== undefined && !(spot === 'cabinet' && clicked.leaf && clicked.bay === bay)) { goToBay(clicked.bay); return; }
      if (clicked.place === 'cat') { if (spot === 'cat') cat.wake(); else go('cat'); return; }
      if (spot === 'globe') { if (clicked.place === 'globe') { pouring = !pouring; describe(); } else go(cameFrom); return; }
      if (['frames', 'window', 'cat', 'cabinet'].includes(spot)) { if (clicked.place !== spot) go(cameFrom); return; }
      if (spot === 'jukebox') { if (clicked.playlist && clicked.playlist === jukebox.current) playCurrentList(); else if (clicked.playlist) turnJukebox(clicked.playlist.index); return; }
      if (spot !== 'records') { if (clicked.place) go(clicked.place); return; }
    }
    if (clicked.calendar && !hand) { if (clicked.year && clicked.year !== $('year').value) turnTo(clicked.year); }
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
    if (spot === 'door' && Math.abs(e.deltaY) > 4) go('records');
    if (!(flicking() || flippingLists()) || drag || glide.done < 1) return;
    const lists = flippingLists(), way = lists && Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (!wheelRest && !lists) reach(e);
    const pixels = way * (e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? 400 : 1);
    if (lists) turnJukebox(jukebox.target + clamp(pixels / 110, -1, 1));
    else active.target = clamp(active.target + clamp(pixels / 110, -1, 1), 0, active.records.length - 1);
    describe();
    clearTimeout(wheelRest);
    wheelRest = setTimeout(() => {
      wheelRest = 0;
      if (!drag) { active.target = Math.round(active.target); turnJukebox(Math.round(jukebox.target)); }
    }, 140);
  }, { passive: false });

  addEventListener('keydown', e => {
    if (e.target === $('look-up')) {  // you are typing: only Escape leaves, and the arrows while there is nothing to move through
      if (e.key === 'Escape') { $('look-up').blur(); go(cameFrom); return; }
      if ($('look-up').value || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('select') && !(e.target === $('place') && /^[1-9]$/.test(e.key))) return;
    const onButton = e.target.closest?.('button, a');
    const place = { 1: 'door', 2: 'records', 3: 'chair', 5: 'jukebox', 6: 'window', 7: 'globe', 8: 'cat' }[e.key];
    if (place) { go(place); return; }
    if (e.key === '4' && frames) { go('frames'); return; }
    if (SIDE_TRIPS.includes(spot) && e.key === 'Escape' && !inHand()) { go(cameFrom); return; }
    if (e.key === 'm') { $('chatter').click(); tell(`Room sound ${chatter.on ? 'on' : 'off'}`); return; }
    if (e.key === 'c') { goToBay(spot === 'cabinet' ? (bay + 1) % CABINET.bays : 0); return; }
    if (spot === 'cabinet' && ['ArrowLeft', 'ArrowRight'].includes(e.key)) { e.preventDefault(); goToBay(clamp(bay + (e.key === 'ArrowRight' ? 1 : -1), 0, CABINET.bays - 1)); return; }
    if (spot === 'cat' && !onButton && ['Enter', ' '].includes(e.key)) { e.preventDefault(); cat.wake(); return; }
    if (spot === 'jukebox') {
      const at = Math.round(jukebox.target);
      const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: Infinity }[e.key];
      if (to !== undefined) { e.preventDefault(); turnJukebox(to); return; }
      if (e.key === 's') { player.shuffle = !player.shuffle; return; }
      if (!onButton && ['Enter', ' '].includes(e.key) || e.key === 'p' && !onDeck() && !jukebox.playing) { e.preventDefault(); playCurrentList(); return; }
    }
    if (spot === 'chair') {
      const turn = { ArrowLeft: [.22, 0], ArrowRight: [-.22, 0], ArrowUp: [0, .12], ArrowDown: [0, -.12] }[e.key];
      if (turn) { e.preventDefault(); lookAround(...turn); return; }
      if (e.key === 'Escape') { go('records'); return; }
    }
    if (spot === 'door' && !['p', 't'].includes(e.key)) {  // any flicking key walks over to the records
      if (/^(Arrow|Home|End)/.test(e.key) || (!onButton && ['Enter', ' '].includes(e.key))) { e.preventDefault(); go('records'); }
      return;
    }
    if (!browsing() && !['p', 't'].includes(e.key) || spot === 'cabinet' && ['b', '[', ']'].includes(e.key)) return;
    if (['ArrowRight', 'ArrowDown'].includes(e.key)) step(1);
    else if (['ArrowLeft', 'ArrowUp'].includes(e.key)) step(-1);
    else if (e.key === 'Home') goTo(0);
    else if (e.key === 'End') goTo(active.records.length - 1);
    else if (e.key === 'b') use(onShelf === albums ? songs : albums);
    else if (e.key === 'Escape') { if (inHand()) pull(); }
    else if (e.key === '[') turnBy(-1);
    else if (e.key === ']') turnBy(1);
    else if (e.key === 'f') flip();
    else if (e.key === 'p') playOrPause();
    else if (e.key === 't') stopMusic();
    else if (!onButton && (e.key === 'Enter' || e.key === ' ')) pull();
    else return;
    e.preventDefault();
  });
  for (const which of shelf) $(which.kind).onclick = () => use(which);
  $('place').onchange = () => {
    if (!$('place').matches(':focus-visible')) $('place').blur();  // clicked, not chosen from the keyboard: don't leave the keyboard on it
    go($('place').value);
  };
  $('to-cabinet').onclick = () => goToBay(bay);
  [...$('doors').children].forEach((button, i) => { button.onclick = () => goToBay(i); });
  $('to-door').onclick = e => {
    if (e.detail) $('to-door').blur(); else $('place').focus();  // it goes away at the door
    go('door');
  };
  $('juke-previous').onclick = () => turnJukebox(Math.round(jukebox.target) - 1);
  $('juke-next').onclick = () => turnJukebox(Math.round(jukebox.target) + 1);
  $('juke-play').onclick = playCurrentList;
  $('juke-shuffle').onclick = () => { player.shuffle = !player.shuffle; };
  $('look-up').oninput = lookUp;
  let telling = 0;
  const tell = words => { notice(words); clearTimeout(telling); telling = setTimeout(() => { if ($('notice').textContent === words) notice(''); }, 2500); };
  const show = (name, on) => { $(name).setAttribute('aria-pressed', on); cabinet.set(name, on); };  // the button, and the switch in the fuse box
  const showNeedle = () => show('needle', player.needleSound);
  // what is outside the window, remembered
  const outsideNow = { time: 'clock', view: 'city', weather: 'clear' };
  try { Object.assign(outsideNow, JSON.parse(localStorage.getItem('room-window'))); } catch { /* as it comes */ }
  const chooseOutside = () => {
    for (const button of $('view').children) button.setAttribute('aria-pressed', outsideNow[button.name] === button.value);
    outside.choose(outsideNow);
  };
  for (const button of $('view').children) button.onclick = () => {
    outsideNow[button.name] = button.value;
    try { localStorage.setItem('room-window', JSON.stringify(outsideNow)); } catch { /* not remembered */ }
    chooseOutside();
  };
  chooseOutside();
  $('needle').onclick = () => { player.needleSound = !player.needleSound; showNeedle(); };
  showNeedle();
  const showChatter = () => show('chatter', chatter.on);
  $('chatter').onclick = () => { chatter.on = !chatter.on; showChatter(); };
  showChatter();
  switches.changed = () => show('lights', !switches.someOff);
  switches.changed();
  $('lights').onclick = () => switches.turnAll(switches.someOff);
  for (const type of ['pointerup', 'keydown']) addEventListener(type, () => chatter.wake(), true);
  $('year').onchange = () => turnTo($('year').value);
  $('previous').onclick = () => step(-1);
  $('next').onclick = () => step(1);
  $('pull').onclick = pull;
  $('flip').onclick = flip;
  $('play').onclick = () => putOn(chosenTrack());
  $('pause').onclick = playOrPause;
  $('take-off').onclick = stopMusic;
  $('skip').onclick = player.next;
  $('back-track').onclick = player.back;
}

// ---------- start ----------
buildBar();
buildTurntable();
calendar = buildCalendar({ THREE, scene, drawn });
house.dims(calendar.group);
lightIncense();
globe = buildGlobe({ THREE, scene, drawn, glow, wood, ROOM });
cat = buildCat({ THREE, scene, drawn });
house.dims(cat.group);
cat.changed = () => describe();
outside = buildWindow({ THREE, scene, drawn, ROOM });
outside.frame.forEach(house.paint);
shine = buildWallLights({ scene, drawn, ROOM }, UNIT);
jukebox = Object.assign(buildJukebox({ fader, THREE, scene, drawn, write, glow, plainCover, ROOM }), { status: '', playing: null });  // playing: the playlist that is on
resize();
addEventListener('resize', resize);
renderer.setAnimationLoop(frame);
connect();
try {
  for (const which of boxes) { which.group.position.copy(which.goal); if (which !== card) buildCrate(which); }
  const lists = await turnTo('all');
  if (lists.albums.length) {
    $('year').replaceChildren(new Option('All time', 'all'), ...lists.years.map(each => new Option(each, each)));
    showYear();
    watchForStirring();
    listen();
    fillJukebox();
    $('places').hidden = $('boxes').hidden = $('controls').hidden = $('hint').hidden = false;
  } else {
    message('The crate is empty', 'Upload your Spotify export on the dashboard to fill it.');
  }
} catch (error) {
  console.error(error);
  message("Couldn't load your records", 'Check the app is still running, then reload this page.');
}
