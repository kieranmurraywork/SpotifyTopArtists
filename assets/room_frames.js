// Your listening records, framed on the clear part of the wall by the bar. The frames are pictures drawn
// once each, so they cost next to nothing to show.
export const FRAMES = { x: 33.8, y: 8, z: 23.7, w: 11, h: 9.2 };  // the middle of the group, and its size

const WIDE = 3.4, GAP = .4, TOP = 5.7, FACT = 3.1, SCALE = 200;  // SCALE: pixels to a unit

// found: what /room/achievements.json says. year: 'all' or the year they are
// for. Returns { group, year, words (the same in text, a line per frame), takeDown() }
export function buildFrames({ THREE, scene, drawn, write }, found, year) {
  let up = true;
  const group = new THREE.Group(), wood = new THREE.MeshBasicMaterial({ color: 0x4a2812 });
  const plays = item => `${item.plays.toLocaleString('en-GB')} ${item.plays === 1 ? 'play' : 'plays'}`;

  const hang = (column, y, height, paint) => {
    const face = new THREE.MeshBasicMaterial();
    const show = picture => {
      if (!up) return;
      face.map?.dispose();
      face.map = drawn(WIDE * SCALE, height * SCALE, (c, w, h) => {
        const g = c.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#c08a48'); g.addColorStop(.5, '#7a4f24'); g.addColorStop(1, '#4a2c12');
        c.fillStyle = g; c.fillRect(0, 0, w, h);
        c.fillStyle = '#120805'; c.fillRect(22, 22, w - 44, h - 44);
        c.fillStyle = '#2a150c'; c.fillRect(28, 28, w - 56, h - 56);
        c.textAlign = 'center'; c.textBaseline = 'top';
        paint(c, w, h, picture);
      });
      face.needsUpdate = true;
    };
    show(null);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(.3, height, WIDE), [wood, face, wood, wood, wood, wood]);
    mesh.position.set(0, y, (column - 1) * (WIDE + GAP));
    group.add(mesh);
    return show;
  };
  const text = (c, words, y, size, weight, colour, lines, w) => {
    c.fillStyle = colour;
    return write(c, words, w / 2, y, w - 100, size, weight, lines);
  };

  found.top.forEach((item, column) => {
    const show = hang(column, (FRAMES.h - TOP) / 2, TOP, (c, w, h, picture) => {
      const side = w - 120, top = 60;
      c.fillStyle = '#1a0c07'; c.fillRect(60, top, side, side);
      if (picture) {  // whole, never cropped
        const fit = side / Math.max(picture.width, picture.height), across = picture.width * fit, down = picture.height * fit;
        c.drawImage(picture, (w - across) / 2, top + (side - down) / 2, across, down);
      } else {
        c.globalAlpha = .5; text(c, item.title[0].toUpperCase(), top + side * .3, side * .4, 700, '#c08a48', 1, w); c.globalAlpha = 1;
      }
      let y = text(c, `MOST STREAMED ${item.kind.toUpperCase()}${year === 'all' ? '' : ` · ${year}`}`, top + side + 34, 32, 650, '#d9a05a', 1, w) + 10;
      y = text(c, item.title, y, 52, 700, '#f3e6d2', 2, w);
      if (item.by) text(c, item.by, y + 2, 34, 400, '#c9b59a', 1, w);
      text(c, plays(item), h - 104, 44, 650, '#ffc27a', 1, w);
    });
    if (!item.picture) return;
    const picture = new Image();
    picture.crossOrigin = 'anonymous';
    picture.onload = () => show(picture);  // if it never arrives, the plain frame stays
    picture.src = item.picture;
  });
  found.facts.forEach((fact, column) => {
    hang(column, (FACT - FRAMES.h) / 2, FACT, (c, w, h) => {
      text(c, fact.label.toUpperCase(), 100, 32, 650, '#d9a05a', 1, w);
      text(c, fact.value, 210, 88, 700, '#f3e6d2', 1, w);
      text(c, fact.detail, 390, 34, 400, '#c9b59a', 2, w);
    });
  });

  group.position.set(FRAMES.x, FRAMES.y, FRAMES.z);
  scene.add(group);
  const words = [...found.top.map(item => `Most streamed ${item.kind}: ${item.title}${item.by ? ` by ${item.by}` : ''}, ${plays(item)}`),
                 ...found.facts.map(({ label, value, detail }) => `${label}: ${value}, ${detail}`)];
  return { group, year, words, takeDown() {
    up = false;
    scene.remove(group);
    for (const mesh of group.children) {
      mesh.geometry.dispose();
      for (const material of mesh.material) { material.map?.dispose(); material.dispose(); }
    }
  } };
}
