// An antique globe on a wooden stand, left of the record unit. Its top half lifts back and it is full of whisky.
const { drawOldMap } = await import(`./room_oldmap.js${new URL(import.meta.url).search}`);
export const GLOBE = { x: -10.4, y: -1.2, z: .9, r: 3 };  // the middle of the ball, and its size

// Returns { group, move(dt, open, calm) }
export function buildGlobe({ THREE, scene, drawn, glow, wood, ROOM }) {
  const { r } = GLOBE, group = new THREE.Group(), lid = new THREE.Group();
  group.position.set(GLOBE.x, GLOBE.y, GLOBE.z);
  scene.add(group);
  const add = (shape, material, x = 0, y = 0, z = 0, parent = group) => {
    const mesh = new THREE.Mesh(shape, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  // ---------- the ball: an old map ----------
  const map = drawn(4096, 2048, drawOldMap);
  map.wrapS = THREE.RepeatWrapping;
  const skin = new THREE.MeshStandardMaterial({ map, roughness: .5, emissive: 0xffd8a8, emissiveMap: map, emissiveIntensity: .1 });
  const half = top => {  // the top or bottom of the ball, with its half of the map, Europe to the front
    const shape = new THREE.SphereGeometry(r, 64, 24, 0, Math.PI * 2, top ? 0 : Math.PI / 2, Math.PI / 2).rotateY(-1.75), { uv } = shape.attributes;
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) / 2 + (top ? .5 : 0));
    return shape;
  };
  add(half(false), skin);
  lid.position.set(0, 0, -r);  // the hinge, at the back
  group.add(lid);
  add(half(true), skin, 0, 0, r, lid);
  // inside the lid: a night sky in blue and gold
  const heavens = drawn(1024, 512, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#16264a'); g.addColorStop(1, '#22365c');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.fillStyle = c.strokeStyle = '#d8a850';
    for (let i = 0; i < 190; i++) { c.globalAlpha = .35 + Math.random() * .6; c.beginPath(); c.arc(Math.random() * w, Math.random() * h, 1 + Math.random() * 2.4, 0, 7); c.fill(); }
    c.lineWidth = 1.6;
    for (let i = 0; i < 13; i++) {  // made-up constellations
      let x = (i + .5) / 13 * w, y = h * (.3 + Math.random() * .5);
      for (let k = 0; k < 5; k++) {
        const nx = x + (Math.random() - .4) * 60, ny = y + (Math.random() - .5) * 90;
        c.globalAlpha = .5; c.beginPath(); c.moveTo(x, y); c.lineTo(nx, ny); c.stroke();
        c.globalAlpha = 1; c.beginPath(); c.arc(nx, ny, 3.4, 0, 7); c.fill();
        x = nx; y = ny;
      }
    }
  });
  add(new THREE.SphereGeometry(r * .97, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: heavens, side: THREE.BackSide, roughness: .8, emissive: 0xffffff, emissiveMap: heavens, emissiveIntensity: .4 }), 0, 0, r, lid);

  // ---------- brass and wood ----------
  const brass = new THREE.MeshStandardMaterial({ color: 0xb98a44, roughness: .32, metalness: .55, emissive: 0x3a2208 });
  const timber = new THREE.MeshStandardMaterial({ map: wood('#6a3418', '#2a1006'), roughness: .45, emissive: 0x1c0b05 });
  const ring = (radius, thick, material, y, parent = group, z = 0) => { add(new THREE.TorusGeometry(radius, thick, 10, 72).rotateX(Math.PI / 2), material, 0, y, z, parent); };
  ring(r * .985, .07, brass, .05, lid, r);
  ring(r * .985, .07, brass, -.05);
  const band = add(new THREE.RingGeometry(r + .04, r + .62, 72).rotateX(-Math.PI / 2), timber, 0, -.12);  // the wide ring it sits in
  band.material = timber;
  add(new THREE.CylinderGeometry(r + .62, r + .5, .34, 72, 1, true), timber, 0, -.29);
  add(new THREE.SphereGeometry(.17, 16, 12), brass, 0, .18, r * 2 + .12, lid);  // the knob to lift it by
  const floor = ROOM.floor - GLOBE.y, long = -.4 - floor;
  const turned = [[.0, 0], [.2, 0], [.26, .1], [.17, .28], [.13, .6], [.25, 1.1], [.29, 1.7], [.17, 2.3], [.27, 2.5], [.17, 2.7], [.22, 3.6], [.33, 4.6], [.2, 5], [.32, 5.2], [.32, 6], [0, 6]];
  const leg = new THREE.LatheGeometry(turned.map(([across, up]) => new THREE.Vector2(across, up * long / 6)), 20);
  for (let i = 0; i < 4; i++) {
    const turn = Math.PI / 4 + i * Math.PI / 2, x = Math.cos(turn) * (r + .3), z = Math.sin(turn) * (r + .3);
    add(leg, timber, x, floor, z);
    const rail = add(new THREE.CylinderGeometry(.09, .09, (r + .3) * 1.02, 10).rotateZ(Math.PI / 2), timber, x / 2, floor + 1.35, z / 2);
    rail.rotation.y = -turn;
  }
  add(new THREE.CylinderGeometry(.75, .65, .22, 32), timber, 0, floor + 1.35);
  add(new THREE.CylinderGeometry(.1, .16, 1.75, 14), brass, 0, floor + 2.3);
  const shadow = add(new THREE.CircleGeometry(r * 1.6, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false,
    map: drawn(128, 128, (c, w) => {
      const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
      g.addColorStop(0, 'rgba(0,0,0,.75)'); g.addColorStop(.6, 'rgba(0,0,0,.45)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(0, 0, w, w);
    }) }), 0, floor + .03);
  shadow.renderOrder = -1;

  // ---------- the whisky ----------
  const TRAY = -1.15, inside = new THREE.Group();
  inside.position.y = TRAY;
  group.add(inside);
  const lathe = points => new THREE.LatheGeometry(points.map(([across, up]) => new THREE.Vector2(across, up)), 24);
  add(new THREE.CylinderGeometry(2.68, 2.62, .1, 56), new THREE.MeshStandardMaterial({ map: wood('#7a4220', '#34160a'), roughness: .5, emissive: 0x2a1207 }), 0, -.05, 0, inside);
  add(new THREE.SphereGeometry(r * .97, 48, 12, 0, Math.PI * 2, Math.PI / 2, .42), new THREE.MeshStandardMaterial({ color: 0x5a1c14, side: THREE.BackSide, roughness: .9, emissive: 0x1c0705 }), 0, -TRAY, 0, inside);
  const amber = (top, bottom) => new THREE.MeshPhongMaterial({ specular: 0xfff0d0, shininess: 90, emissive: 0xffffff, emissiveIntensity: .55, map: null,
    emissiveMap: drawn(8, 128, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#241006'); g.addColorStop(.3, '#3a1a08'); g.addColorStop(.36, top); g.addColorStop(1, bottom);
      c.fillStyle = g; c.fillRect(0, 0, w, h);
    }), color: 0x2a1408 });
  const label = (name, small, paper, ink) => new THREE.MeshBasicMaterial({ map: drawn(256, 200, (c, w, h) => {
    c.fillStyle = paper; c.fillRect(0, 0, w, h);
    c.strokeStyle = ink; c.lineWidth = 5; c.strokeRect(9, 9, w - 18, h - 18);
    c.fillStyle = ink; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '700 40px Georgia, serif'; c.fillText(name, w / 2, 78, w - 44);
    c.font = 'italic 500 25px Georgia, serif'; c.fillText(small, w / 2, 132, w - 44);
  }), color: 0xd8c4a4 });
  const square = lathe([[0, 0], [.46, 0], [.5, .07], [.5, 1.35], [.42, 1.55], [.17, 1.72], [.15, 2.15], [.2, 2.2], [.2, 2.42], [0, 2.44]]);
  const round = lathe([[0, 0], [.52, 0], [.6, .2], [.58, .8], [.4, 1.25], [.17, 1.55], [.15, 1.95], [.2, 2], [.2, 2.2], [0, 2.22]]);
  for (const [shape, x, z, words, light, deep, wide, up] of [
    [square, -1.35, -.75, ['OLD NEEDLE', 'aged 12 years', '#efe0c0', '#4a1a10'], '#e08a2c', '#8a3c0c', .51, .72],
    [round, -.35, -1.35, ['B-SIDE', 'single malt', '#22120c', '#e0b060'], '#c8641c', '#6a2408', .6, .5],
    [square, .85, -1.2, ['LAST ORDERS', 'peated', '#e6d2a8', '#1e3a34'], '#f0a840', '#a05a14', .51, .72],
    [round, 1.65, -.3, ['SLOW GROOVE', 'cask strength', '#efe0c0', '#5a2410'], '#d8782a', '#7a300c', .6, .5]]) {
    add(shape, amber(light, deep), x, 0, z, inside);
    add(new THREE.CylinderGeometry(wide, wide, .66, 20, 1, true, -.72, 1.44), label(...words), x, up, z, inside);
  }
  const crystal = new THREE.MeshPhongMaterial({ color: 0xc8a070, specular: 0xffffff, shininess: 120, transparent: true, opacity: .34, side: THREE.DoubleSide, depthWrite: false });
  const dram = new THREE.MeshBasicMaterial({ color: 0xc87420 });
  const tumbler = lathe([[0, .05], [.3, .05], [.3, 0], [.33, 0], [.39, .72], [.36, .72], [.31, .1]]);
  for (const [x, z, full] of [[-1.05, .75, 1], [0, 1.15, 0], [1, .8, 1]]) {
    if (full) add(new THREE.CylinderGeometry(.33, .3, .2, 24), dram, x, .2, z, inside);
    add(tumbler, crystal, x, 0, z, inside).renderOrder = 1;
  }
  const warmth = glow(GLOBE.x, GLOBE.y + .6, GLOBE.z + .4, 7, 0);

  let open = 0;
  return { group, move(dt, wanted, calm) {
    const goal = wanted ? 1 : 0;
    if (open !== goal) open = calm ? goal : Math.min(1, Math.max(0, open + Math.sign(goal - open) * dt / 1.7));
    const eased = open * open * (3 - 2 * open);
    lid.rotation.x = -eased * 1.38;
    inside.visible = open > 0;
    warmth.material.opacity = .4 * eased;
    warmth.visible = open > 0;
  } };
}
