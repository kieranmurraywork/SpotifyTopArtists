// The jukebox in the far left corner, between the records and the bar, and your playlists in its window.
// Like the rest of the room it is unlit with its light painted on. The lights glow but never follow the music:
// Spotify doesn't allow visuals timed to it.
export const JUKEBOX = { x: 31.6, z: -1.95, wide: 6, straight: 10.4, deep: 4.4, window: 8.1 };  // window: its middle, up from the floor

const BIG = 2.5, SMALL = .95, BESIDE = 1.82, EDGE = 2.3;  // covers: the one you're on, its neighbours and where they are
const NEAR = 4, FAR = 10;                                // covers are fetched this close by, and dropped this far away

// Where the cover `away` places from the middle goes: whole covers side by side, none over another
function placeInWindow(away) {
  const far = Math.abs(away), side = Math.sign(away);
  const mix = (a, b, t) => a + (b - a) * t;
  if (far <= 1) return { x: side * mix(0, BESIDE, far), size: mix(BIG, SMALL, far) };
  return { x: side * mix(BESIDE, EDGE, Math.min(1, far - 1)), size: SMALL * Math.max(0, 2 - far) };
}

// plainCover: draws a cover for { title, artist }. Returns the jukebox: group, playlists, position and target (as for
// a box of records), current, show(playlists), move(dt, speed), light(words) and scroll(dt) for the strip of
// LEDs, glow(dt, colour or null) for the lights round it, and hit(object), the playlist a click landed on
export function buildJukebox({ fader, THREE, scene, drawn, write, glow, plainCover, ROOM }) {
  const { wide, straight, deep } = JUKEBOX, half = wide / 2, tall = straight + half;
  const group = new THREE.Group(), front = deep / 2;
  const plain = options => new THREE.MeshBasicMaterial(options);
  group.position.set(JUKEBOX.x, ROOM.floor, JUKEBOX.z);
  group.rotation.y = -Math.PI / 2;  // facing the door
  scene.add(group);
  const add = (shape, material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(shape, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };

  // ---------- the cabinet: a flat front with a round top, everything on it painted ----------
  const outline = new THREE.Shape();
  outline.moveTo(-half, 0); outline.lineTo(half, 0); outline.lineTo(half, straight);
  outline.absarc(0, straight, half, 0, Math.PI); outline.lineTo(-half, 0);
  const face = drawn(768, Math.round(768 * tall / wide), (c, w, h) => {
    const unit = w / wide;
    c.fillStyle = '#4a1a0e'; c.fillRect(0, 0, w, h);
    c.setTransform(unit, 0, 0, unit, w / 2, h);  // from here on: units, x from the middle and -y up from the floor
    const block = (left, bottom, across, high, colour) => { c.fillStyle = colour; c.fillRect(left, -bottom - high, across, high); };
    const fade = (from, to, ...stops) => {
      const g = c.createLinearGradient(0, -from, 0, -to);
      stops.forEach((colour, i) => g.addColorStop(i / (stops.length - 1), colour));
      return g;
    };
    for (let i = 0; i < 90; i++) {  // the grain of the wood
      c.strokeStyle = `rgba(20,6,2,${.1 + Math.random() * .25})`; c.lineWidth = .01 + Math.random() * .03;
      const x = (Math.random() - .5) * wide, bend = (Math.random() - .5) * .5;
      c.beginPath(); c.moveTo(x, 0); c.bezierCurveTo(x + bend, -tall / 3, x - bend, -tall / 1.5, x, -tall); c.stroke();
    }
    // a lit fan in the round top
    c.save(); c.beginPath(); c.arc(0, -straight, 2.35, Math.PI, 0); c.closePath(); c.clip();
    const fan = c.createRadialGradient(0, -straight, 0, 0, -straight, 2.35);
    fan.addColorStop(0, '#ffdf9a'); fan.addColorStop(.35, '#f0983c'); fan.addColorStop(.75, '#b83a22'); fan.addColorStop(1, '#6a1a16');
    c.fillStyle = fan; c.fillRect(-3, -straight - 3, 6, 3);
    c.strokeStyle = '#2a0c06'; c.lineWidth = .07;
    for (let ray = 1; ray < 12; ray++) {
      const turn = Math.PI * ray / 12;
      c.beginPath(); c.moveTo(0, -straight); c.lineTo(Math.cos(turn) * 3, -straight - Math.sin(turn) * 3); c.stroke();
    }
    c.fillStyle = '#c98a3c'; c.beginPath(); c.arc(0, -straight, .5, Math.PI, 0); c.fill();
    c.restore();
    // the window, dark so the covers stand out
    block(-2.4, 6.55, 4.8, 3.3, '#b8803c'); block(-2.33, 6.62, 4.66, 3.16, fade(6.6, 9.8, '#2c0f08', '#120504'));
    // the strip for the playlist's name goes at 5.35 to 6.35; a row of keys under it
    for (let key = 0; key < 10; key++) block(-2.2 + key * .45, 4.6, .36, .42, fade(4.6, 5.02, '#a87a44', '#ffe8bd'));
    // the speaker, lit from behind
    block(-2.4, .9, 4.8, 3.4, '#b8803c');
    block(-2.3, 1, 4.6, 3.2, fade(1, 4.2, '#5a130c', '#c8481f', '#f0983c'));
    c.fillStyle = '#2a0c06';
    for (let bar = -9; bar <= 9; bar++) c.fillRect(bar * .245 - .05, -4.2, .1, 3.2);
    c.strokeStyle = '#d9a050'; c.lineWidth = .1;
    for (const size of [.5, 1, 1.5]) { c.beginPath(); c.moveTo(-size * 1.4, -2.6); c.lineTo(0, -2.6 - size); c.lineTo(size * 1.4, -2.6); c.lineTo(0, -2.6 + size); c.closePath(); c.stroke(); }
    block(-half, 0, wide, .6, '#160604');
  });
  face.repeat.set(1 / wide, 1 / tall);  // the shape's own units → the picture
  face.offset.set(.5, 0);
  face.wrapS = face.wrapT = THREE.ClampToEdgeWrapping;
  const cabinet = new THREE.ExtrudeGeometry(outline, { depth: deep, bevelEnabled: false, curveSegments: 28 });
  add(cabinet, [plain({ map: face }), plain({ color: 0x3a140b })], 0, 0, -front);

  // glowing tubes round the edge, with a brass rim inside them
  const around = away => {
    const path = new THREE.CurvePath(), at = (x, y) => new THREE.Vector3(x, y, 0);
    path.add(new THREE.LineCurve3(at(-away, .8), at(-away, straight)));
    const arc = [];
    for (let i = 0; i <= 24; i++) arc.push(at(-Math.cos(Math.PI * i / 24) * away, straight + Math.sin(Math.PI * i / 24) * away));
    path.add(new THREE.CatmullRomCurve3(arc));
    path.add(new THREE.LineCurve3(at(away, straight), at(away, .8)));
    return path;
  };
  const tubeLight = (...colours) => drawn(1024, 8, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w, 0);
    colours.forEach((colour, i) => g.addColorStop(i / (colours.length - 1), colour));
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(255,250,225,${.2 + Math.random() * .5})`; c.fillRect(Math.random() * w, 0, 2, h); }  // bubbles
  });
  const tube = radius => new THREE.TubeGeometry(around(2.75), 90, radius, 10);
  add(tube(.22), plain({ map: tubeLight('#ff5a3c', '#ff9a3c', '#ffd070', '#8fd0a0', '#ffd070', '#ff9a3c', '#ff5a3c') }), 0, 0, front + .05);
  add(new THREE.TubeGeometry(around(2.47), 90, .05, 6), plain({ color: 0xd9a050 }), 0, 0, front + .05);
  // its light on the wall behind (the cabinet hides the middle of it) and on the floor
  const halo = glow(JUKEBOX.x + front - .4, ROOM.floor + 9, JUKEBOX.z, 25, .5);
  const pool = add(new THREE.PlaneGeometry(13, 11), plain({ map: glow.texture, color: 0xff7a48, transparent: true, opacity: .55,
                                                           depthWrite: false, blending: THREE.AdditiveBlending }), 0, .05, front + 2.5);
  pool.rotation.x = -Math.PI / 2;

  // The same three again in the colour of the album that is playing, faded in over the usual ones
  const white = drawn(128, 128, (c, w) => {
    const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,.8)'); g.addColorStop(.15, 'rgba(255,255,255,.45)');
    g.addColorStop(.5, 'rgba(255,255,255,.12)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, w);
  });
  const albumTube = add(tube(.226), plain({ map: tubeLight('#c8c8c8', '#ffffff', '#c8c8c8', '#ffffff', '#c8c8c8'), transparent: true }), 0, 0, front + .05);
  const albumHalo = halo.clone(), albumPool = pool.clone();
  scene.add(albumHalo); group.add(albumPool);
  for (const mesh of [albumHalo, albumPool]) { mesh.material = mesh.material.clone(); mesh.material.map = white; }
  const album = fader();
  function glowIn(dt, colour) {
    album.move(dt, colour);
    for (const [usual, own, strength] of [[null, albumTube, 1], [halo, albumHalo, .5], [pool, albumPool, .55]]) {
      own.visible = album.amount > 0;
      own.material.color.copy(album.colour);
      own.material.opacity = strength * album.amount;
      if (usual) usual.material.opacity = strength * (1 - album.amount);
    }
  }

  // ---------- the strip of LEDs over the window ----------
  // Words are drawn small, a pixel to an LED, and each pixel becomes a dot. They go round at a steady pace.
  const ROWS = 14, DOT = 6, SEEN = 130, MOST = 1300, PACE = 26;  // SEEN: columns in view; MOST: the widest words; PACE: columns a second
  const leds = plain({ color: 0xffffff }), led = { words: null, columns: SEEN, at: 0 };
  add(new THREE.PlaneGeometry(4.74, .56), plain({ color: 0xb8803c }), 0, 10.13, front + .015);
  add(new THREE.PlaneGeometry(4.66, 4.66 * ROWS / SEEN), leds, 0, 10.13, front + .025);
  function light(words) {
    if (led.words === words) return;
    led.words = words;
    const small = Object.assign(document.createElement('canvas'), { width: MOST, height: ROWS }).getContext('2d', { willReadFrequently: true });
    small.font = '700 12px "Helvetica Neue", Arial, sans-serif';
    let text = words;
    while (small.measureText(text).width > MOST - 40) text = `${text.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
    const wide = Math.ceil(small.measureText(text).width), moves = wide > SEEN - 4;
    led.columns = moves ? wide + 36 : SEEN;  // a gap before it comes round again
    led.at = 0;
    small.fillStyle = '#fff'; small.textBaseline = 'middle';
    small.fillText(text, moves ? 3 : Math.round((SEEN - wide) / 2), ROWS / 2 + .5);
    const lit = small.getImageData(0, 0, led.columns, ROWS).data;
    leds.map?.dispose();
    leds.map = drawn(led.columns * DOT, ROWS * DOT, (c, w, h) => {
      c.fillStyle = '#0d0403'; c.fillRect(0, 0, w, h);
      for (let y = 0; y < ROWS; y++) for (let x = 0; x < led.columns; x++) {
        const bright = lit[(y * led.columns + x) * 4 + 3] / 255;
        c.fillStyle = bright > .2 ? `rgba(255,${Math.round(70 + 80 * bright)},40,${Math.min(1, bright * 1.3)})` : '#260b07';
        c.fillRect(x * DOT + 1, y * DOT + 1, DOT - 1, DOT - 1);
      }
    });
    leds.map.wrapS = THREE.RepeatWrapping;
    leds.map.repeat.x = SEEN / led.columns;
    leds.needsUpdate = true;
  }
  function scroll(dt) {
    if (led.columns === SEEN) return;
    led.at = (led.at + dt * PACE) % led.columns;
    leds.map.offset.x = led.at / led.columns;
  }
  light('');

  // ---------- the playlists ----------
  const square = new THREE.PlaneGeometry(1, 1), strip = plain({ color: 0xffffff });
  add(new THREE.PlaneGeometry(4.7, 1), strip, 0, 5.85, front + .02);
  let written;  // what the strip says
  function writeStrip(name, small) {
    if (written === name + small) return;
    written = name + small;
    strip.map?.dispose();
    strip.map = drawn(1128, 240, (c, w, h) => {
      c.fillStyle = '#f0dfbd'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#a8321e'; c.fillRect(0, 0, w, 14); c.fillRect(0, h - 14, w, 14);
      c.fillStyle = '#2a1008'; c.textAlign = 'center'; c.textBaseline = 'top';
      write(c, name, w / 2, small ? 46 : 78, w - 70, 78, 700, 1);
      c.globalAlpha = .7; write(c, small, w / 2, 150, w - 70, 44, 500, 1);
    });
    strip.needsUpdate = true;
  }

  function dress(card) {  // give a card its cover
    const wear = texture => {
      if (!card.wanted) { texture.dispose(); return; }
      const { width, height } = texture.image, most = Math.max(width, height);
      card.shape = [width / most, height / most];  // whole, whatever its shape
      card.mesh.material.map = texture;
      card.mesh.material.color.set(0xffffff);
      card.mesh.material.needsUpdate = true;
      layOut();
    };
    card.wanted = true;
    const drawOne = () => wear(plainCover({ title: card.name, artist: card.owner }));
    if (!card.cover) { drawOne(); return; }
    new THREE.TextureLoader().setCrossOrigin('anonymous').load(card.cover, texture => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      wear(texture);
    }, undefined, drawOne);
  }
  function undress(card) {
    card.wanted = false;
    card.mesh.material.map?.dispose();
    card.mesh.material.map = null;
  }

  function layOut() {
    for (const card of jukebox.playlists) {
      const away = card.index - jukebox.position, { x, size } = placeInWindow(away);
      card.mesh.visible = size > .02;
      if (Math.abs(away) <= NEAR && !card.wanted) dress(card);
      else if (Math.abs(away) > FAR && card.wanted) undress(card);
      if (!card.mesh.visible) continue;
      card.mesh.position.set(x, JUKEBOX.window + .1, front + .08);
      card.mesh.scale.set(size * card.shape[0], size * card.shape[1], 1);
    }
  }

  const jukebox = {
    group, playlists: [], position: 0, target: 0,
    get current() { return jukebox.playlists[Math.max(0, Math.min(jukebox.playlists.length - 1, Math.round(jukebox.target)))]; },
    show(playlists) {
      for (const card of jukebox.playlists) { undress(card); card.mesh.material.dispose(); group.remove(card.mesh); }
      jukebox.position = jukebox.target = 0;
      jukebox.playlists = playlists.map((playlist, index) => {
        const mesh = new THREE.Mesh(square, plain({ color: 0x2c1610 }));
        mesh.visible = false;
        group.add(mesh);
        return { ...playlist, index, mesh, shape: [1, 1], wanted: false };
      });
      layOut();
    },
    say: writeStrip, light, scroll, glow: glowIn,
    move(dt, speed) {
      if (jukebox.position === jukebox.target) return;
      jukebox.position += (jukebox.target - jukebox.position) * (1 - Math.exp(-speed * dt));
      if (Math.abs(jukebox.target - jukebox.position) < .0005) jukebox.position = jukebox.target;
      layOut();
    },
    hit: object => jukebox.playlists.find(({ mesh }) => mesh === object),
  };
  writeStrip('Your playlists', '');
  return jukebox;
}
