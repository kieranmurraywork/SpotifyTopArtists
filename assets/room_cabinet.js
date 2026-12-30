// The cabinet under the records: four doors that look shut for good until you click one, each with something behind it.
// Its own directions: x from the middle of the unit, y 0 is the top of the unit, z 0 the front of the doors.
const WIDE = 3.95, TOP = -.5, DEEP = 4.4, SHELF = -5.2, THICK = .16;
export const CABINET = { deep: DEEP, middle: bay => (bay - 1.5) * WIDE, bays: 4, shelf: SHELF };

// Returns { group (put it at the front of the unit), bays: a group for each to put things in (y 0: its shelf, z 0: its
// middle), open(bay): how far, 0 to 1, move(dt, bay (or -1: all shut), calm), hit(object): { bay, leaf: is it the door } or null }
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
  const brass = new THREE.MeshBasicMaterial({ color: 0x8a6030 });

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
    add(.14, .7, .05, (left ? 1 : -1) * (w - .52), .6, THICK + .02, brass, hinge);
    group.add(hinge);
    doors.push({ hinge, way: left ? -1 : 1, open: 0 });
    hinge.traverse(part => { part.userData.bay = i; part.userData.leaf = true; });
    for (const part of [wall, shelf]) part.userData.bay = i;
    seen.push(hinge, wall, shelf, bay);
  }

  // ---------- what is on and under the shelves ----------
  const solid = (color, map = null) => new THREE.MeshLambertMaterial({ color, map });
  const pale = wood('#a8713f', '#4d2c12'), worn = wood('#6a3c1c', '#2a1206');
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
  // the first two doors: a crate of 12" records and a box of 7" ones; the others: a card catalogue and a fuse box
  const crate = (parent, size, many) => {
    const w = 3.4 * size, d = 2.9 * size, slat = .7 * size, t = .1;
    for (const y of [.4, 1.2]) {
      for (const z of [-1, 1]) add(w, slat, t, 0, y * size, z * d / 2, solid(0xffffff, pale), parent);
      for (const x of [-1, 1]) add(t, slat, d, x * w / 2, y * size, 0, solid(0xffffff, pale), parent);
    }
    for (let i = 0; i < many; i++) add(3.05 * size, 3.05 * size, .045, (Math.random() - .5) * .05, 1.6 * size, d * (.42 - .84 * i / many), solid(covers[(i * 3 + 1) % 8]), parent).rotation.x = -.12;
  };
  crate(bays[0], 1, 18);
  crate(bays[1], .62, 13);
  const drawer = drawn(256, 128, (c, w, h) => {
    c.fillStyle = '#7a4522'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#3a1a0a'; c.lineWidth = 8; c.strokeRect(4, 4, w - 8, h - 8);
    c.fillStyle = '#b98a44'; c.fillRect(74, 30, 108, 44); c.fillStyle = '#eadfc6'; c.fillRect(81, 36, 94, 32);
    c.fillStyle = '#4a3420'; c.fillRect(94, 48, 68, 3); c.fillRect(104, 56, 48, 2);
    c.fillStyle = '#c99a50'; c.beginPath(); c.arc(w / 2, 96, 9, 0, 7); c.fill();
  });
  add(3.3, 3.7, 2.4, 0, 1.85, -.3, solid(0xffffff, worn), bays[2]);
  for (let row = 0; row < 4; row++) for (const x of [-.8, .8]) add(1.5, .8, .1, x, .5 + row * .9, .93, solid(0xffffff, drawer), bays[2]);
  add(2.7, 3.4, .3, 0, 2.1, -1.7, solid(0x4a5450), bays[3]);
  add(2.4, 3.1, .06, 0, 2.1, -1.53, solid(0x2c3330), bays[3]);
  for (let i = 0; i < 3; i++) {
    add(.5, .85, .1, -.75 + i * .75, 2.4, -1.47, solid(0x151817), bays[3]);
    add(.16, .4, .3, -.75 + i * .75, 2.55, -1.35, brass, bays[3]).rotation.x = -.5;
    add(.62, .24, .02, -.75 + i * .75, 1.65, -1.49, solid(0xe4dac4), bays[3]);
  }

  const gentle = x => x * x * (3 - 2 * x);
  return {
    group, bays, seen,
    open: bay => gentle(doors[bay].open),
    move(dt, bay, calm) {
      let lit = 0;
      doors.forEach((door, i) => {
        const to = i === bay ? 1 : 0;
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
    },
    hit(object) {
      for (let part = object; part && part !== group; part = part.parent) {
        const i = part.userData.bay ?? bays.indexOf(part);
        if (i >= 0) return { bay: i, leaf: Boolean(part.userData.leaf) };
      }
      return null;
    },
  };
}
