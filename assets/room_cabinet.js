// The cabinet under the records: four doors that look shut for good until you click one, each with something behind it.
// Its own directions: x from the middle of the unit, y 0 is the top of the unit, z 0 the front of the doors.
const WIDE = 3.95, TOP = -.5, DEEP = 4.4, SHELF = -5.2, THICK = .16;
export const CABINET = { deep: DEEP, wide: WIDE, middle: bay => (bay - 1.5) * WIDE, bays: 4, shelf: SHELF };

// Returns { group (put it at the front of the unit), bays: a group for each to put things in (y 0: its shelf, z 0: its
// middle), open(bay): how far, 0 to 1, move(dt, wanted(bay): should it be open, calm), hit(object): { bay, leaf: is it the door, fuse:
// the switch's name } or null, set(fuse, on), slide(out): the top drawer of the catalogue }
export function buildCabinet({ THREE, scene, drawn, wood, skin, floor }) {
  const group = new THREE.Group(), high = TOP - floor, across = WIDE * 4;
  scene.add(group);
  const add = (w, h, d, x, y, z, material, parent = group) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const brass = new THREE.MeshBasicMaterial({ color: 0x8a6030 }), handles = brass.clone();

  // ---------- inside: painted light, warm at the top where the lamp is ----------
  const inside = (across_, down, light) => drawn(256, 256, (c, w) => {
    c.fillStyle = '#1d0d06'; c.fillRect(0, 0, w, w);
    c.strokeStyle = '#000'; c.globalAlpha = .18;
    for (let i = 0; i < 46; i++) { const x = Math.random() * w; c.lineWidth = .5 + Math.random() * 1.5; c.beginPath(); c.moveTo(x, 0); c.lineTo(x + (Math.random() - .5) * 8, w); c.stroke(); }
    c.globalAlpha = 1;
    const g = c.createRadialGradient(w * across_, w * down, 0, w * across_, w * down, w * 1.05);
    g.addColorStop(0, `rgba(255,176,96,${light})`); g.addColorStop(.45, `rgba(200,96,40,${light * .45})`); g.addColorStop(1, 'rgba(90,34,12,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, w);
  });
  const paint = map => new THREE.MeshBasicMaterial({ map });
  const back = paint(inside(.5, .06, .62)), side = paint(inside(.6, .04, .4)), board = paint(inside(.5, .5, .4)), dark = new THREE.MeshBasicMaterial({ color: 0x0b0402 });
  add(across, high, .1, 0, TOP - high / 2, -DEEP + .05, dark);
  for (const y of [TOP - .06, floor + .08]) add(across, .14, DEEP, 0, y, -DEEP / 2 - .1, dark);
  for (let i = 0; i <= 4; i++) add(THICK, high, DEEP - .22, (i - 2) * WIDE + (i === 0 ? THICK / 2 : i === 4 ? -THICK / 2 : 0), TOP - high / 2, -DEEP / 2 - .11, [i === 4 ? skin : side, i === 0 ? skin : side, dark, dark, dark, dark]);
  const bulb = new THREE.MeshBasicMaterial({ color: 0xffd9a0 }), light = new THREE.PointLight(0xffb066, 0, 10, 1.5);
  scene.add(light);  // one for all four, in the one that is open: a light added later would make the room stutter

  // ---------- the doors ----------
  const seen = [], bays = [], doors = [];
  for (let i = 0; i < 4; i++) {
    const x = CABINET.middle(i), left = i < 2, bay = new THREE.Group();
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(WIDE - THICK, high - .28), back);
    wall.position.set(x, TOP - high / 2, -DEEP + .11);
    group.add(wall);
    const shelf = add(WIDE - THICK, .14, DEEP - .5, x, SHELF - .07, -DEEP / 2 - .15, [dark, dark, board, dark, new THREE.MeshBasicMaterial({ color: 0x6a3818 }), dark]);
    add(WIDE - .7, .07, .1, x, TOP - .17, -.42, bulb);
    bay.position.set(x, SHELF, -DEEP / 2 - .15);
    group.add(bay);
    bays.push(bay);

    const hinge = new THREE.Group(), w = WIDE - .05, h = high - .06, middle = (left ? 1 : -1) * w / 2;
    hinge.position.set(x - middle, TOP - high / 2, -THICK);
    const shape = new THREE.BoxGeometry(w, h, THICK), { position, uv } = shape.attributes;
    for (let k = 0; k < position.count; k++) uv.setXY(k, (x + position.getX(k)) / across + .5, position.getY(k) / high + .5);  // one plank across all four
    const leaf = new THREE.Mesh(shape, skin);
    leaf.position.set(middle, 0, THICK / 2);
    leaf.receiveShadow = true;
    hinge.add(leaf);
    add(.14, .7, .05, (left ? 1 : -1) * (w - .52), .6, THICK + .02, handles, hinge);
    group.add(hinge);
    doors.push({ hinge, way: left ? -1 : 1, open: 0 });
    hinge.traverse(part => { part.userData.bay = i; part.userData.leaf = true; });
    for (const part of [wall, shelf]) part.userData.bay = i;
    seen.push(hinge, wall, shelf, bay);
  }

  // ---------- what is on and under the shelves ----------
  const solid = (color, map = null) => new THREE.MeshLambertMaterial({ color, map });
  const worn = wood('#6a3c1c', '#2a1206');
  const covers = [0x7a2f22, 0x2d4a55, 0xb08a4a, 0x45532f, 0x51304a, 0x8a5a30, 0x26364e, 0x9a8f7a];
  // under them: old sleeves lying flat, books, a folded blanket
  const low = floor + .15 - SHELF;
  for (let i = 0; i < 9; i++) add(3, .07, 3, (Math.random() - .5) * .16, low + .04 + i * .075, (Math.random() - .5) * .16, solid(covers[(i * 5 + 2) % 8]), bays[0]).rotation.y = (Math.random() - .5) * .14;
  for (let i = 0; i < 6; i++) add(.3 + (i % 3) * .1, 1.25 + (i * 7 % 4) * .1, 1.5, -1.25 + i * .42, low + .7, .3, solid(covers[(i * 3) % 8]), bays[1]);
  for (let i = 0; i < 4; i++) add(3 - i * .06, .24, 2.5, 0, low + .13 + i * .25, .1, solid([0x8a3a28, 0x7a3222][i % 2]), bays[2]);
  for (const [x, z, size] of [[-.8, .5, .5], [.35, .2, .62], [1.2, .7, .36]]) {
    const tin = new THREE.Mesh(new THREE.CylinderGeometry(size, size, size * 1.5, 24), solid([0x6a5a48, 0x3f5148, 0x8a4a2a][Math.round(size * 10) % 3]));
    tin.position.set(x, low + size * .75, z);
    bays[3].add(tin);
  }
  // behind the first two doors are boxes of records (room.js); the others: a card catalogue and a fuse box
  const drawer = drawn(256, 128, (c, w, h) => {
    c.fillStyle = '#7a4522'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#3a1a0a'; c.lineWidth = 8; c.strokeRect(4, 4, w - 8, h - 8);
    c.fillStyle = '#b98a44'; c.fillRect(74, 30, 108, 44); c.fillStyle = '#eadfc6'; c.fillRect(81, 36, 94, 32);
    c.fillStyle = '#4a3420'; c.fillRect(94, 48, 68, 3); c.fillRect(104, 56, 48, 2);
    c.fillStyle = '#c99a50'; c.beginPath(); c.arc(w / 2, 96, 9, 0, 7); c.fill();
  });
  add(3.3, 3.7, 2.4, 0, 1.85, -.3, solid(0xffffff, worn), bays[2]);
  for (let row = 0; row < 4; row++) for (const x of [-.8, .8]) if (row < 3 || x > 0) add(1.5, .8, .1, x, .5 + row * .9, .93, solid(0xffffff, drawer), bays[2]);
  const top = new THREE.Group();  // the one that slides out, full of cards
  top.position.set(-.8, 3.2, .93);
  bays[2].add(top);
  add(1.5, .8, .1, 0, 0, 0, solid(0xffffff, drawer), top);
  add(1.36, .1, 1.6, 0, -.32, -.85, solid(0x5a3218), top);
  for (let i = 0; i < 14; i++) add(1.24, .56, .03, 0, .0, -.12 - i * .1, solid(i % 5 ? 0xe9dfc8 : 0xc9a56a), top).rotation.x = -.14;
  add(1.5, .74, .02, -.8, 3.2, .91, dark, bays[2]);  // the hole it leaves
  add(2.7, 3.4, .3, 0, 2.1, -1.7, solid(0x4a5450), bays[3]);
  add(2.4, 3.1, .06, 0, 2.1, -1.53, solid(0x2c3330), bays[3]);
  // its switches: a lever, a label, and a small light that shows it is on
  const FUSES = [['chatter', 'ROOM SOUND'], ['needle', 'NEEDLE'], ['lights', 'ALL LIGHTS']], fuses = {};
  FUSES.forEach(([name, label], i) => {
    const whole = new THREE.Group(), lever = new THREE.Group(), lamp = new THREE.MeshBasicMaterial({ color: 0x2a1a10 });
    whole.position.set(-.76 + i * .76, 2.2, -1.47);
    whole.userData.fuse = name;
    bays[3].add(whole);
    add(.5, 1, .1, 0, 0, 0, solid(0x151817), whole);
    lever.position.z = .05;
    whole.add(lever);
    add(.15, .5, .13, 0, .22, .06, brass, lever);
    add(.24, .14, .2, 0, .46, .08, solid(0x8a2f1e), lever);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(.07, 14, 10), lamp);
    glow.position.set(0, .82, .02);
    whole.add(glow);
    const words = drawn(256, 80, (c, w, h) => {
      c.fillStyle = '#e4dac4'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#33261a'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '700 40px system-ui, sans-serif';
      c.fillText(label, w / 2, h / 2 + 2, w - 20);
    });
    add(.68, .21, .02, 0, -.78, -.02, new THREE.MeshBasicMaterial({ map: words, color: 0xc8b090 }), whole);
    const reach = add(.74, 2.1, .5, 0, 0, .2, dark, whole);  // easier to hit than the lever itself
    reach.visible = false;  // (a ray still finds it)
    fuses[name] = { lever, lamp, on: null, at: 0 };
  });

  let pulling = 0, pulled = 0;
  const gentle = x => x * x * (3 - 2 * x);
  return {
    group, bays, seen, handles,
    open: bay => gentle(doors[bay].open),
    move(dt, wanted, calm) {
      let lit = 0;
      doors.forEach((door, i) => {
        const to = wanted(i) ? 1 : 0;
        if (door.open !== to) {
          door.open = calm ? to : Math.min(1, Math.max(0, door.open + Math.sign(to - door.open) * dt / 1.1));
          door.hinge.rotation.y = door.way * gentle(door.open) * 1.85;
        }
        bays[i].visible = door.open > 0;  // nothing to draw behind a shut door
        if (door.open <= lit) return;
        lit = door.open;
        light.position.set(group.position.x + CABINET.middle(i), TOP - .9, group.position.z + .2);
      });
      light.intensity = 20 * gentle(lit);
      for (const fuse of Object.values(fuses)) {
        fuse.at += ((fuse.on ? 1 : -1) - fuse.at) * (calm ? 1 : 1 - Math.exp(-18 * dt));
        fuse.lever.rotation.x = fuse.at > 0 ? fuse.at * .25 : Math.PI + fuse.at * .25 + (1 + fuse.at) * -Math.PI;
      }
      pulled += (pulling - pulled) * (calm ? 1 : 1 - Math.exp(-6 * dt));
      top.position.z = .93 + pulled;
    },
    set(name, on) { fuses[name].on = on; fuses[name].lamp.color.set(on ? 0xffb050 : 0x2a1a10); },
    slide(out) { pulling = out ? .75 : 0; },
    hit(object) {
      let fuse;
      for (let part = object; part && part !== group; part = part.parent) {
        fuse ??= part.userData.fuse;
        const i = part.userData.bay ?? bays.indexOf(part);
        if (i >= 0) return { bay: i, leaf: Boolean(part.userData.leaf), fuse };
      }
      return null;
    },
  };
}
