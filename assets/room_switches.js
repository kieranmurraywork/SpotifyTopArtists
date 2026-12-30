// What you can switch in the room: lamps, candles, the neon sign, and the lights of the house. How you leave them is remembered.
const MEMORY = 'room-lights-off';

// Returns { add(name, [width, height, depth] and [x, y, z] of where a click counts (null: only with all the others), set(on, atOnce)), shapes (to aim a
// ray at), at(shape): its name, toggle(name), turnAll(on), someOff, changed() (set by the room) }
export function buildSwitches({ THREE, scene }) {
  const switches = new Map(), unseen = new THREE.MeshBasicMaterial();
  let off;
  try { off = new Set(JSON.parse(localStorage.getItem(MEMORY)) ?? []); } catch { off = new Set(); }
  const all = {
    shapes: [], changed() {},
    get someOff() { return [...switches.keys()].some(name => off.has(name)); },
    add(name, size, place, set) {
      if (size) {
        const shape = new THREE.Mesh(new THREE.BoxGeometry(...size), unseen);  // bigger than the thing, so it is easy to hit
        shape.visible = false;  // (a ray still finds it)
        shape.position.set(...place);
        shape.userData.switch = name;
        scene.add(shape);
        all.shapes.push(shape);
      }
      switches.set(name, set);
      if (off.has(name)) set(false, true);
    },
    toggle(name) {
      const on = off.has(name);
      if (on) off.delete(name); else off.add(name);
      switches.get(name)(on, false);
      remember();
    },
    turnAll(on) {
      for (const [name, set] of switches) {
        if (on !== off.has(name)) continue;  // already as wanted
        if (on) off.delete(name); else off.add(name);
        set(on, false);
      }
      remember();
    },
  };
  function remember() {
    try { localStorage.setItem(MEMORY, JSON.stringify([...off])); } catch { /* not remembered */ }
    all.changed();
  }
  return all;
}
