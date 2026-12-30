// What fills the bar: lit bottle shelves, the neon sign, stools, booths and small tables with lamps.
// Same axes and sizes as room_bar.js (one unit is four inches, the bar is at +x), and like the room itself
// everything is unlit with its light painted on, and repeated shapes are drawn in one go.
// The far wall is kept clear from z = 18 to the right wall, for the frames.
export function buildFurniture({ THREE, scene, drawn, glow, ROOM, switches, calm }) {
  const quarter = Math.PI / 2, { floor } = ROOM;
  const plain = options => new THREE.MeshBasicMaterial(options);
  const block = (w, h, d, x, y, z, material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    scene.add(mesh);
    return mesh;
  };
  const tube = (top, bottom, height, sides = 24) => new THREE.CylinderGeometry(top, bottom, height, sides);
  // One shape in many places: [x, y, z, size = 1]
  const repeat = (shape, material, places, colours) => {
    const mesh = new THREE.InstancedMesh(shape, material, places.length), at = new THREE.Matrix4();
    places.forEach(([x, y, z, size = 1], i) => {
      mesh.setMatrixAt(i, at.makeScale(size, size, size).setPosition(x, y, z));
      if (colours) mesh.setColorAt(i, new THREE.Color(colours[i]));
    });
    scene.add(mesh);
    return mesh;
  };
  const paint = (many, i, strength) => {  // one of the many brighter or darker
    many.setColorAt(i, new THREE.Color().setScalar(strength));
    many.instanceColor.needsUpdate = true;
  };
  const UNLIT_TOP = .3;
  // Lit from the top, fading down
  const fading = (top, middle, bottom) => drawn(8, 128, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, top); g.addColorStop(.45, middle); g.addColorStop(1, bottom);
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  });

  const dark = plain({ color: 0x1a0b06 }), brass = plain({ color: 0x8a6030 }), trim = plain({ color: 0x3a1c0f });
  const darkBrass = plain({ map: fading('#a87a3c', '#5a3a1a', '#1c0f07') });

  // ---------- the bottle shelves ----------
  const SHELVES = [2.8, 5.8, 8.8], FROM = 1.5, TO = 17, wide = TO - FROM, middle = (FROM + TO) / 2, wall = ROOM.bar - .05;
  const low = SHELVES[0] - .2, high = SHELVES.at(-1) + 3, tall = high - low;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(wide, tall), plain({ map: drawn(1024, Math.round(1024 * tall / wide), (c, w, h) => {
    c.fillStyle = '#1c0a05'; c.fillRect(0, 0, w, h);
    for (const shelf of SHELVES) {  // lit from behind: a glowing sheet, brightest low down where its strip of light is
      const y = h * (high - shelf) / tall, reach = h * 2.9 / tall;
      const g = c.createLinearGradient(0, y, 0, y - reach);
      g.addColorStop(0, '#ffd08a'); g.addColorStop(.12, '#f5a850'); g.addColorStop(.5, '#d07a30'); g.addColorStop(1, '#8a4218');
      c.fillStyle = g; c.fillRect(0, y - reach, w, reach);
    }
    const sides = c.createLinearGradient(0, 0, w, 0);
    sides.addColorStop(0, 'rgba(10,3,1,.5)'); sides.addColorStop(.12, 'rgba(10,3,1,0)');
    sides.addColorStop(.88, 'rgba(10,3,1,0)'); sides.addColorStop(1, 'rgba(10,3,1,.5)');
    c.fillStyle = sides; c.fillRect(0, 0, w, h);
  }) }));
  panel.rotation.y = -quarter;
  panel.position.set(wall, (low + high) / 2, middle);
  scene.add(panel);
  glow(wall - 1.7, (low + high) / 2, middle, 1, .3).scale.set(wide * 1.7, tall * 1.9, 1);  // what spills out into the room
  for (const y of SHELVES) block(1.5, .18, wide, wall - .75, y - .09, middle, trim);
  block(1.7, .3, wide + .8, wall - .8, high + .15, middle, trim);
  for (const z of [FROM - .2, TO + .2]) block(1.6, tall, .4, wall - .8, (low + high) / 2, z, dark);

  // across a bottle: the light comes through the glass, less at its thick edges, and not through its paper label
  const bottleSkin = drawn(256, 256, (c, w, h) => {
    const g = c.createLinearGradient(w * .5, 0, w, 0);
    for (const [at, shade] of [[0, '#2c2c2c'], [.16, '#8c8c8c'], [.34, '#ffffff'], [.5, '#e4e4e4'], [.68, '#ffffff'], [.86, '#8c8c8c'], [1, '#2c2c2c']]) g.addColorStop(at, shade);
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.fillStyle = '#8a7a62'; c.fillRect(w * .62, h * (1 - .355), w * .26, h * .07);
  });
  const outline = points => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 14);
  const shapes = [
    outline([[0, 0], [.3, 0], [.32, .08], [.32, 1.35], [.25, 1.6], [.11, 1.85], [.1, 2.4], [.13, 2.45], [0, 2.5]]),  // wine
    outline([[0, 0], [.38, 0], [.4, .08], [.4, 1.05], [.34, 1.25], [.13, 1.4], [.12, 1.75], [.17, 1.8], [0, 2]]),    // whisky
    outline([[0, 0], [.25, 0], [.27, .08], [.27, 1.55], [.2, 1.75], [.1, 1.9], [.1, 2.2], [.13, 2.25], [0, 2.3]]),   // gin
  ];
  const glassColours = ['#b8641e', '#d08a34', '#7a2414', '#3f6a34', '#8a4a18', '#c9a878', '#2f5a5c', '#a03a1c'];
  const bottles = shapes.map(() => ({ places: [], colours: [] }));
  for (const y of SHELVES) for (let z = FROM + .6; z < TO - .5; z += .72 + Math.random() * .22) {
    if (Math.random() < .08) continue;  // a gap where one has been taken down
    const { places, colours } = bottles[Math.floor(Math.random() * shapes.length)];
    places.push([wall - .7 - Math.random() * .25, y, z, .95 + Math.random() * .15]);
    colours.push(glassColours[Math.floor(Math.random() * glassColours.length)]);
  }
  shapes.forEach((shape, i) => repeat(shape, plain({ map: bottleSkin }), bottles[i].places, bottles[i].colours));

  // ---------- the neon sign ----------
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(20, 5), plain({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    map: drawn(2048, 512, (c, w, h) => {
      c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
      c.save(); c.translate(w / 2, h / 2); c.scale(1, h / w);  // its light on the wall
      const g = c.createRadialGradient(0, 0, 0, 0, 0, w / 2);
      g.addColorStop(0, 'rgba(255,50,70,.3)'); g.addColorStop(.6, 'rgba(255,40,60,.1)'); g.addColorStop(1, 'rgba(255,40,60,0)');
      c.fillStyle = g; c.fillRect(-w / 2, -w / 2, w, w); c.restore();
      c.font = '500 158px "Avenir Next", "Century Gothic", Futura, system-ui, sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = c.lineCap = 'round';
      const words = 'LATE NIGHT RECORDS', line = (width, colour, blur = 0) => {
        c.lineWidth = width; c.strokeStyle = colour; c.shadowColor = '#ff2f4e'; c.shadowBlur = blur;
        c.strokeText(words, w / 2, h / 2, w * .76);
      };
      line(9, '#c0203a', 70); line(9, '#e03350', 26); line(6, '#ff6f80'); line(2.5, '#ffd9d4');
    }) }));
  sign.rotation.y = -quarter;
  sign.position.set(wall - .4, 13.4, middle);
  sign.material.userData.own = true;
  scene.add(sign);
  let sputter = [];
  switches.add('neon', [1, 3.4, 16], [wall - .6, 13.4, middle], (on, atOnce) => {
    sputter.forEach(clearTimeout);
    const glows = strength => sign.material.color.setScalar(strength), UNLIT = .06;
    if (!on || atOnce || calm) { glows(on ? 1 : UNLIT); return; }
    sputter = [[0, .8], [70, UNLIT], [190, 1], [250, .2], [420, .9], [470, .4], [540, 1]].map(([after, strength]) => setTimeout(glows, after, strength));
  });

  // ---------- on and around the counter ----------
  const COUNTER = 3;
  const stools = [3.5, 7.9, 12.3, 16.7, 21.1].map(z => [22, floor, z]);
  const tables = [[9.5, 17.5], [15.5, 9]];
  const lowStools = tables.flatMap(([x, z]) => [[x - 3, floor, z + 1.4, .68], [x + 2.6, floor, z - 2, .68]]);
  const seats = [...stools, ...lowStools];
  const leather = plain({ map: fading('#7a2c1a', '#5a1c10', '#1e0805') }), leatherTop = plain({ color: 0x6e2616 });
  repeat(tube(1.15, 1.05, .7).translate(0, 7, 0), [leather, leatherTop, dark], seats);
  repeat(tube(.16, .16, 6.4, 12).translate(0, 3.4, 0), darkBrass, seats);
  repeat(tube(.9, 1.05, .2).translate(0, .1, 0), darkBrass, seats);
  repeat(new THREE.TorusGeometry(.85, .07, 8, 28).rotateX(quarter).translate(0, 2.4, 0), brass, seats);
  const rail = new THREE.Mesh(tube(.12, .12, 24, 10).rotateX(quarter), brass);
  rail.position.set(24.4, floor + 1.4, 13.5);
  scene.add(rail);
  block(.5, 1.9, .5, 27, COUNTER + .95, 8, brass);  // beer taps
  block(.5, .45, 2.6, 27, COUNTER + 2, 8, brass);
  for (const z of [7, 8, 9]) block(.16, .9, .2, 26.7, COUNTER + 2.6, z, trim);
  repeat(tube(.24, .18, .62, 14).translate(0, .31, 0), plain({ color: 0xb87a48, transparent: true, opacity: .45, depthWrite: false }),
         [11.4, 12, 12.6, 13.2].flatMap(z => [[27, COUNTER, z], [27.6, COUNTER, z + .1]]));

  // ---------- small lamps, and the tables under them ----------
  const lampGlow = plain({ map: fading('#c4702c', '#ffc070', '#d9853a') });
  const lamps = [], lamp = (x, y, z) => { lamps.push([x, y, z]); halos.push(glow(x, y + 1.5, z, 4.2, .4, true)); halos.at(-1).material.userData.own = true; };
  const halos = [], tops = [];  // for each lamp: its glow, and what sets the light on its table
  const tableTop = drawn(256, 256, (c, w) => {
    c.fillStyle = '#2c130a'; c.fillRect(0, 0, w, w);
    const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w * .6);
    g.addColorStop(0, 'rgba(255,160,80,.75)'); g.addColorStop(.4, 'rgba(210,95,38,.3)'); g.addColorStop(1, 'rgba(120,40,15,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, w);
  });
  const lit = plain({ map: tableTop });
  for (const each of [lampGlow, lit]) each.userData.own = true;
  const small = repeat(tube(2.3, 2.2, .3, 40), [trim, lit, dark], tables.map(([x, z]) => [x, floor + 6, z]), tables.map(() => 0xffffff));
  tables.forEach((_, i) => tops.push(on => paint(small, i, on ? 1 : UNLIT_TOP)));
  repeat(tube(.2, .2, 5.8, 12), darkBrass, tables.map(([x, z]) => [x, floor + 3, z]));
  repeat(tube(1.2, 1.4, .2), dark, tables.map(([x, z]) => [x, floor + .1, z]));
  for (const [x, z] of tables) lamp(x, floor + 6.15, z);

  // ---------- booths along the right wall, each under one of its lamps ----------
  const cushion = drawn(512, 256, (c, w, h) => {
    c.fillStyle = '#64200f'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) {  // stitched channels
      const g = c.createLinearGradient(i * w / 8, 0, (i + 1) * w / 8, 0);
      g.addColorStop(0, 'rgba(10,2,1,.8)'); g.addColorStop(.4, 'rgba(255,140,80,.16)'); g.addColorStop(1, 'rgba(10,2,1,.7)');
      c.fillStyle = g; c.fillRect(i * w / 8, 0, w / 8, h);
    }
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(255,130,60,.22)'); g.addColorStop(.4, 'rgba(0,0,0,.1)'); g.addColorStop(1, 'rgba(0,0,0,.7)');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  });
  const padded = plain({ map: cushion, color: 0x8c8c8c }), end = plain({ map: fading('#4a2412', '#2a1209', '#0e0503') });
  const deep = 7, z = ROOM.right - deep / 2 - .1;
  for (const x of [6, -8]) {
    for (const side of [-1, 1]) {
      block(.9, 9.6, deep, x + side * 6.5, floor + 4.8, z, [padded, padded, trim, dark, end, end]);
      block(3.4, 1.1, deep - .3, x + side * 4.4, floor + 4.1, z, [padded, padded, leatherTop, dark, leather, leather]);
      block(3, 3.6, deep - .6, x + side * 4.4, floor + 1.8, z, end);
    }
    const top = lit.clone();
    block(4.6, .3, deep - .8, x, floor + 7, z, [trim, trim, top, dark, trim, trim]);
    tops.push(on => top.color.setScalar(on ? 1 : UNLIT_TOP));
    block(.7, 6.9, .7, x, floor + 3.4, z, dark);
    lamp(x, floor + 7.15, z + .6);
  }
  repeat(tube(.45, .55, .15), brass, lamps.map(([x, y, z]) => [x, y + .07, z]));
  repeat(tube(.06, .06, 1.2, 8), brass, lamps.map(([x, y, z]) => [x, y + .7, z]));
  const shades = repeat(tube(.45, .8, .9), lampGlow, lamps.map(([x, y, z]) => [x, y + 1.6, z]), lamps.map(() => 0xffffff));
  lamps.forEach(([x, y, z], i) => switches.add(`lamp ${i + 1}`, [2, 2.6, 2], [x, y + 1.2, z], on => {
    paint(shades, i, on ? 1 : .13);
    halos[i].visible = on;
    tops[i](on);
  }));
}
