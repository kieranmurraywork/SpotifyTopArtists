// The room around the records. Seen from the door: the records are on a sideboard along the left wall
// (z = WALL_Z), the bar is across the far end (+x), and the armchair is in the near left corner (-x).
// One unit is four inches, and y = 0 is the top of the sideboard.
// Most of the light here is painted on rather than worked out for every frame: that is what keeps it smooth.
export const ROOM = { left: -5.6, right: 30, door: -33, bar: 34, floor: -7.5, ceiling: 15.5 };

export function buildRoom({ THREE, scene, box, drawn, wood, glow }) {
  const wide = ROOM.bar - ROOM.door, deep = ROOM.right - ROOM.left, high = ROOM.ceiling - ROOM.floor;
  const middle = { x: (ROOM.bar + ROOM.door) / 2, y: (ROOM.ceiling + ROOM.floor) / 2, z: (ROOM.right + ROOM.left) / 2 };
  const plain = options => new THREE.MeshBasicMaterial(options);

  // A surface `w` by `h` units with pools of lamplight painted on: [across, down, radius, strength] in units
  const painted = (w, h, base, pools, details = () => {}) => {
    const scale = 2048 / Math.max(w, h);
    return drawn(Math.round(w * scale), Math.round(h * scale), (c, cw, ch) => {
      c.fillStyle = base; c.fillRect(0, 0, cw, ch);
      details(c, scale, cw, ch);
      c.globalCompositeOperation = 'lighter';
      for (const [x, y, radius, strength] of pools) {
        const g = c.createRadialGradient(x * scale, y * scale, 0, x * scale, y * scale, radius * scale);
        g.addColorStop(0, `rgba(255,138,62,${strength})`); g.addColorStop(.35, `rgba(220,95,36,${strength * .45})`);
        g.addColorStop(.7, `rgba(160,55,20,${strength * .13})`); g.addColorStop(1, 'rgba(120,40,15,0)');
        c.fillStyle = g; c.fillRect(0, 0, cw, ch);
      }
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = .02;  // a little grain, so dark fades don't show steps
      for (let i = 0; i < 26000; i++) {
        c.fillStyle = Math.random() < .5 ? '#000' : '#ffb070';
        c.fillRect(Math.random() * cw, Math.random() * ch, 2, 2);
      }
    });
  };
  const panelling = (c, scale, w, h) => {
    const rail = h - 7.3 * scale;
    c.fillStyle = '#150806'; c.fillRect(0, rail, w, h - rail);         // darker wood up to the rail
    c.fillStyle = '#2c140c'; c.fillRect(0, rail - .35 * scale, w, .35 * scale);
    c.fillStyle = '#0c0403';
    for (let x = 0; x < w; x += 2.2 * scale) c.fillRect(x, 0, .1 * scale, h);
    c.fillRect(0, h - .8 * scale, w, .8 * scale);                      // skirting
  };
  const surface = (w, h, map, x, y, z, turnX, turnY) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), plain({ map }));
    mesh.position.set(x, y, z);
    mesh.rotation.set(turnX, turnY, 0);
    scene.add(mesh);
  };

  const quarter = Math.PI / 2, wall = '#1c0b08';
  const along = x => x - ROOM.door;  // place in the room → distance across the left wall's, floor's or ceiling's picture
  const up = y => ROOM.ceiling - y;  // height in the room → distance down a wall's picture
  // left wall, behind the records: across runs from the door to the bar
  surface(wide, high, painted(wide, high, wall, [[along(1.5), up(5), 13, .15], [along(-13), up(3), 10, .26], [along(25), up(5), 9, .2]], panelling),
          middle.x, middle.y, ROOM.left, 0, 0);
  // right wall: across runs from the bar to the door
  surface(wide, high, painted(wide, high, wall, [[14, up(6), 9, .42], [28, up(6), 9, .42], [42, up(6), 9, .42], [56, up(6), 9, .42]], panelling),
          middle.x, middle.y, ROOM.right, 0, Math.PI);
  // far wall, behind the bar: across runs from the left wall to the right
  surface(deep, high, painted(deep, high, wall, [[8, up(5), 11, .4], [17, up(6), 11, .4], [29.2, up(9.5), 9, .5]], panelling),
          ROOM.bar, middle.y, middle.z, 0, -quarter);
  // the wall with the door in it: across runs from the right wall to the left
  surface(deep, high, painted(deep, high, wall, [[11, up(9), 9, .25]], (c, scale, w, h) => {
    panelling(c, scale, w, h);
    c.fillStyle = '#331a0f'; c.fillRect(6.4 * scale, h - 21 * scale, 9.2 * scale, 21 * scale);
    c.fillStyle = '#1a0c07'; c.fillRect(7 * scale, h - 20.4 * scale, 8 * scale, 20.4 * scale);
    c.fillStyle = '#5a4a3a'; c.fillRect(8 * scale, h - 19 * scale, 6 * scale, 8 * scale);
  }), ROOM.door, middle.y, middle.z, 0, quarter);
  // floorboards: across from the door to the bar, down from the left wall to the right
  surface(wide, deep, painted(wide, deep, '#140906',
    [[along(2), 11, 12, .3], [along(-11.5), 22, 11, .36], [along(20), 9, 7, .24], [along(20), 18, 7, .24], [along(20), 26, 7, .18], [along(9.5), 23, 6, .16], [along(15.5), 14.6, 6, .16],
     [along(6), 31, 12, .14], [along(-22), 31, 10, .14]],
    (c, scale, w, h) => {
      for (let y = 0; y < h; y += 1.5 * scale) {
        c.fillStyle = `rgba(70,32,16,${.12 + Math.random() * .3})`; c.fillRect(0, y, w, 1.42 * scale);
        c.fillStyle = '#080302';
        for (let x = Math.random() * 14 * scale; x < w; x += (9 + Math.random() * 8) * scale) c.fillRect(x, y, .08 * scale, 1.42 * scale);
      }
      const shade = (x, y, dw, dh) => {  // under the furniture
        c.filter = `blur(${scale}px)`; c.fillStyle = 'rgba(0,0,0,.75)';
        c.fillRect(x * scale, y * scale, dw * scale, dh * scale); c.filter = 'none';
      };
      shade(along(-7), 0, 17, 9.6); shade(along(-17.5), 13.5, 8, 8); shade(along(24.5), 7, 6, 25);
      shade(along(-15), 28.5, 28, 7);  // booths
      for (const [x, z] of [[9.5, 17.5], [15.5, 9]]) shade(along(x - 1.5), z + 4.1, 3, 3);
    }), middle.x, ROOM.floor, middle.z, -quarter, 0);
  surface(wide, deep, painted(wide, deep, '#0d0504', [[along(26), 21.6, 9, .14], [along(26), 15.6, 9, .14], [along(26), 9.6, 9, .14]], (c, scale, w, h) => {
    c.fillStyle = '#070202'; for (let x = 4; x < w / scale; x += 8) c.fillRect(x * scale, 0, .9 * scale, h);
  }), middle.x, ROOM.ceiling, middle.z, quarter, 0);

  // strings of small bulbs, sagging high along the left wall, well over the records and the calendar
  const bulbs = [], wires = [];
  for (const [height, sag, offset] of [[9.7, .75, 0], [8.4, .6, 2.4]]) {
    for (let span = -7; span < 7; span++) {
      const hang = t => new THREE.Vector3(offset + (span + t) * 5, height - sag * 4 * t * (1 - t), ROOM.left + .35);
      for (let i = 0; i < 24; i++) wires.push(hang(i / 24), hang((i + 1) / 24));
      for (let i = 2; i <= 24; i += 4) bulbs.push(hang(i / 24).add(new THREE.Vector3(0, -.1, 0)));
    }
  }
  const inside = bulbs.filter(({ x }) => x < ROOM.bar - 1 && x > ROOM.door + 1);
  scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wires), new THREE.LineBasicMaterial({ color: 0x080403 })));
  const beads = new THREE.InstancedMesh(new THREE.SphereGeometry(.07, 10, 6), plain({ color: 0xffe0b0 }), inside.length);
  inside.forEach(({ x, y, z }, i) => beads.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, y, z)));
  scene.add(beads);
  const haze = new THREE.Points(new THREE.BufferGeometry().setFromPoints(inside.map(p => p.clone().setZ(p.z + .1))),
    new THREE.PointsMaterial({ map: glow.texture, size: 1.3, transparent: true, opacity: .9, depthWrite: false,
                               blending: THREE.AdditiveBlending }));
  scene.add(haze);

  // lamps on long cords: over the records, over the bar
  const shade = new THREE.CylinderGeometry(.35, 1.15, 1, 28, 1, true), cord = new THREE.CylinderGeometry(.03, .03, 1, 6);
  const tin = plain({ color: 0x1d120c, side: THREE.DoubleSide }), bulb = new THREE.SphereGeometry(.32, 16, 12), hot = plain({ color: 0xffdca6 });
  const pendant = (x, y, z, size) => {
    const lamp = new THREE.Group(), line = new THREE.Mesh(cord, tin), length = ROOM.ceiling - y - .5;
    line.scale.y = length; line.position.y = .5 + length / 2;
    const globe = new THREE.Mesh(bulb, hot);
    globe.position.y = -.42;
    lamp.add(new THREE.Mesh(shade, tin), globe, line);
    lamp.position.set(x, y, z);
    scene.add(lamp);
    glow(x, y - .6, z, size, .8, true);
  };
  pendant(2.2, 11.2, 5.5, 6);
  for (const z of [4, 10, 16]) pendant(26.5, 9, z, 6);
  // lamps on the right wall
  for (const x of [20, 6, -8, -22]) {
    const globe = new THREE.Mesh(bulb, hot);
    globe.scale.setScalar(1.3);
    globe.position.set(x, 6, ROOM.right - .8);
    scene.add(globe);
    glow(x, 6, ROOM.right - 1.2, 5, .7, true);
  }

  // the bar's counter; room_furniture.js puts everything on and around it
  const face = drawn(1024, 512, (c, w, h) => {
    c.fillStyle = '#2a120a'; c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += w / 8) {
      c.strokeStyle = '#120604'; c.lineWidth = 8; c.strokeRect(x + 14, 50, w / 8 - 28, h - 100);
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(255,140,60,.34)'); g.addColorStop(.5, 'rgba(200,80,30,.08)'); g.addColorStop(1, 'rgba(0,0,0,.45)');
      c.fillStyle = g; c.fillRect(x, 0, w / 8, h);
    }
  });
  const top = plain({ color: 0x6b3216 }), front = plain({ map: face }), side = plain({ color: 0x1c0b06 });
  const counter = new THREE.Mesh(new THREE.BoxGeometry(4, 10, 24), [side, front, side, side, side, side]);
  counter.position.set(27, ROOM.floor + 5, 13.5);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(5.2, .5, 25), [side, plain({ color: 0x8a431d }), top, side, side, side]);
  slab.position.set(26.8, ROOM.floor + 10.25, 13.5);
  scene.add(counter, slab);
}

// The armchair in the near left corner, facing down the room, with a lamp on a table beside it.
// Returns { chair, facing } (facing: radians from +z towards +x).
export function buildArmchair({ THREE, scene, box, drawn, glow, switches }) {
  const facing = 1.76, chair = new THREE.Group();
  const leather = drawn(256, 256, (c, w) => {
    c.fillStyle = '#6a2516'; c.fillRect(0, 0, w, w);
    for (let i = 0; i < 1400; i++) {
      c.fillStyle = `rgba(${Math.random() < .5 ? '20,5,2' : '190,90,50'},${Math.random() * .1})`;
      c.beginPath(); c.arc(Math.random() * w, Math.random() * w, 1 + Math.random() * 5, 0, 7); c.fill();
    }
  });
  const skin = new THREE.MeshLambertMaterial({ map: leather, emissive: 0x150502 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x1c0d07 });
  const roll = (radius, length, x, y, z, along) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 28), skin);
    mesh.position.set(x, y, z);
    mesh.rotation.set(along === 'z' ? Math.PI / 2 : 0, 0, along === 'x' ? Math.PI / 2 : 0);
    chair.add(mesh);
  };
  // (y from the floor; the chair faces +z before it is turned)
  box(6.2, 2.4, 6.6, 0, 2, .2, skin, chair);
  box(5.4, 1.1, 6, 0, 3.7, .6, skin, chair);              // cushion
  box(6.6, 6.6, 1.5, 0, 6, -3.1, skin, chair).rotation.x = -.14;
  roll(.85, 6.6, 0, 9.3, -3.55, 'x');
  for (const side of [-1, 1]) {
    box(1.3, 4.2, 6.8, side * 3.5, 2.9, 0, skin, chair);
    roll(.8, 6.9, side * 3.5, 5.1, 0, 'z');
    for (const z of [-2.8, 2.8]) box(.5, .8, .5, side * 3.4, .4, z, dark, chair);
  }
  chair.position.set(-13.5, ROOM.floor, 12.5);
  chair.rotation.y = facing;
  chair.traverse(mesh => { mesh.castShadow = mesh.receiveShadow = false; });  // the lamp over the records doesn't reach it
  scene.add(chair);

  const rug = new THREE.Mesh(new THREE.CircleGeometry(9, 48), new THREE.MeshLambertMaterial({ emissive: 0x0c0302, map: drawn(512, 512, (c, w) => {
    c.fillStyle = '#4a1712'; c.fillRect(0, 0, w, w);
    for (const [r, colour] of [[250, '#8a5a30'], [238, '#3a100d'], [190, '#8a5a30'], [184, '#551c15'], [90, '#8a5a30'], [84, '#3a100d']]) {
      c.fillStyle = colour; c.beginPath(); c.arc(w / 2, w / 2, r, 0, 7); c.fill();
    }
  }) }));
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(-10.5, ROOM.floor + .03, 12);
  scene.add(rug);

  const table = new THREE.Group(), round = (top, bottom, height, y, material) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, height, 32), material);
    mesh.position.y = y;
    table.add(mesh);
  };
  const lit = new THREE.MeshBasicMaterial({ map: drawn(8, 128, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#c4702c'); g.addColorStop(.55, '#ffc878'); g.addColorStop(1, '#d9853a');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  }) });
  lit.userData.own = true;
  round(1.9, 1.9, .25, 5, dark); round(.2, .2, 4.8, 2.5, dark); round(1.2, 1.4, .25, .15, dark);
  round(.5, .7, .3, 5.3, dark); round(.12, .12, 2, 6.3, dark); round(1, 1.6, 1.9, 8, lit);
  table.position.set(-13.4, ROOM.floor, 19);
  scene.add(table);
  const halo = glow(-13.4, .6, 19, 8, .4, true);
  halo.material.userData.own = true;
  const light = new THREE.PointLight(0xff9a4c, 70, 24, 1.5);
  light.position.set(-12.2, 2.8, 17.6);
  scene.add(light);
  switches.add('armchair lamp', [3.4, 3.6, 3.4], [-13.4, ROOM.floor + 7.6, 19], on => {
    lit.color.setScalar(on ? 1 : .13);
    halo.visible = on;
    light.intensity = on ? 70 : 0;
  });
  return { chair, facing };
}
