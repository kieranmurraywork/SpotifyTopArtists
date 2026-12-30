// A paper calendar on the wall over the records: the year you're looking at in large, and every year in a
// grid below, like the days of a month. Clicking one restocks the boxes.
export const CALENDAR = { w: 3.5, h: 2.75 };

const SCALE = 230, COLUMNS = 5, HEAD = 200, EDGE = 26, FOOT = 18;  // SCALE: pixels to a unit

// Returns { group, show(years, chosen), hit(uv): the year there ('all' for "All time"), or undefined }
export function buildCalendar({ THREE, scene, drawn }) {
  const group = new THREE.Group(), paper = new THREE.MeshBasicMaterial({ color: 0xe2d2b8 });
  const side = new THREE.MeshBasicMaterial({ color: 0x6a5236 });
  const sheet = new THREE.Mesh(new THREE.BoxGeometry(CALENDAR.w, CALENDAR.h, .05), [side, side, side, side, paper, side]);
  const nail = new THREE.Mesh(new THREE.SphereGeometry(.05, 10, 8), new THREE.MeshBasicMaterial({ color: 0xb98a45 }));
  nail.position.set(0, CALENDAR.h / 2 + .28, 0);
  const string = new THREE.Line(new THREE.BufferGeometry().setFromPoints(
    [[-.7, CALENDAR.h / 2], [0, CALENDAR.h / 2 + .28], [.7, CALENDAR.h / 2]].map(([x, y]) => new THREE.Vector3(x, y, 0))),
    new THREE.LineBasicMaterial({ color: 0x9a7a50 }));
  group.add(sheet, nail, string);
  scene.add(group);

  const w = CALENDAR.w * SCALE, h = CALENDAR.h * SCALE;
  let cells = [], shown;
  function show(years, chosen) {
    if (shown === `${years} ${chosen}`) return;
    shown = `${years} ${chosen}`;
    const values = [...years].sort().concat('all'), rows = Math.ceil(values.length / COLUMNS);
    const wide = (w - EDGE * 2) / COLUMNS, high = (h - HEAD - FOOT) / rows;
    cells = values.map((value, i) => ({ value, x: EDGE + i % COLUMNS * wide, y: HEAD + Math.floor(i / COLUMNS) * high, wide, high }));
    paper.map?.dispose();
    paper.map = drawn(w, h, c => {
      c.fillStyle = '#f6ead2'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#a8321e'; c.fillRect(0, 0, w, HEAD - 22);
      c.fillStyle = '#3a120a';
      for (const x of [.3, .7]) { c.beginPath(); c.arc(w * x, 22, 9, 0, 7); c.fill(); }
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = '#fff3dc'; c.font = '700 118px Georgia, serif';
      c.fillText(chosen === 'all' ? 'All time' : chosen, w / 2, HEAD / 2 - 2);
      for (const { value, x, y } of cells) {
        c.strokeStyle = 'rgba(80,40,20,.22)'; c.lineWidth = 2; c.strokeRect(x, y, wide, high);
        const on = value === chosen, size = Math.min(52, high * .5);
        c.fillStyle = on ? '#a8321e' : '#2c1810'; c.font = `${on ? 700 : 600} ${size}px system-ui, sans-serif`;
        c.fillText(value === 'all' ? 'All' : value, x + wide / 2, y + high / 2 + 2);
        if (!on) continue;
        c.strokeStyle = '#c23a22'; c.lineWidth = 7;  // ringed in red pen
        c.beginPath(); c.ellipse(x + wide / 2, y + high / 2, wide * .47, high * .42, -.06, .3, Math.PI * 2 + .55); c.stroke();
      }
    });
    paper.needsUpdate = true;
  }
  return { group, show, hit(object, uv) {
    if (object !== sheet || !uv) return undefined;
    const x = uv.x * w, y = (1 - uv.y) * h;
    return cells.find(cell => x >= cell.x && x < cell.x + cell.wide && y >= cell.y && y < cell.y + cell.high)?.value;
  } };
}
