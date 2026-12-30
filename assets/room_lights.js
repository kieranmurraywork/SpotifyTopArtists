// Lights in the colour of the album that is playing. They change with the record or song and are otherwise
// steady: they never follow the music (Spotify's rules).

import bundle from '/room-lib/index.js';
const { THREE } = bundle;

export const SOFT_WHITE = new THREE.Color(0xc9bfb4);

// The strongest colour in a picture, bright enough to shine; a soft white if there is hardly any colour in it.
// (Its average, used for the spines, is a muddy brown for most covers.)
export function strongColour(picture) {
  const size = 40, HUES = 24, SKIN = [1, 2];  // SKIN: the hues of skin, hair and sepia, which would win on most portraits
  const c = Object.assign(document.createElement('canvas'), { width: size, height: size }).getContext('2d', { willReadFrequently: true });
  c.drawImage(picture, 0, 0, size, size);
  const { data } = c.getImageData(0, 0, size, size), hsl = {}, colour = new THREE.Color();
  const hues = Array.from({ length: HUES }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));
  let all = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const vivid = Math.max(r, g, b) - Math.min(r, g, b);
    const which = Math.floor(colour.setRGB(r, g, b).getHSL(hsl, THREE.LinearSRGBColorSpace).h * HUES) % HUES, hue = hues[which];
    const weight = vivid ** 1.5 * (SKIN.includes(which) ? .35 : 1);
    all += vivid;
    hue.weight += weight; hue.r += r * weight; hue.g += g * weight; hue.b += b * weight;
  }
  if (all / (size * size) < .045) return SOFT_WHITE.clone();
  const near = i => hues[i].weight + .5 * (hues[(i + 1) % HUES].weight + hues[(i + HUES - 1) % HUES].weight);
  const best = hues[hues.reduce((top, _, i) => (near(i) > near(top) ? i : top), 0)];
  // (plain numbers up to here, so say they are screen colours only at the end)
  colour.setRGB(best.r / best.weight, best.g / best.weight, best.b / best.weight).getHSL(hsl, THREE.LinearSRGBColorSpace);
  return colour.setHSL(hsl.h, Math.max(.75, hsl.s), Math.min(.62, Math.max(.52, hsl.l)), THREE.SRGBColorSpace);
}

// A colour that fades: to another one, or out (null). `amount` is how lit it is, 0 to 1.
export function fader() {
  const fade = { colour: new THREE.Color(), amount: 0, move(dt, wanted) {
    const ease = 1 - Math.exp(-2.2 * dt), to = wanted ? 1 : 0;
    if (wanted) { if (fade.amount < .01) fade.colour.copy(wanted); else fade.colour.lerp(wanted, ease); }
    fade.amount += (to - fade.amount) * ease;
    if (Math.abs(to - fade.amount) < .002) fade.amount = to;
  } };
  return fade;
}

// The lights of the house: the hanging lamps, the wall lamps, the strings of bulbs and the shelves behind the bar. Their
// light is mostly painted on, so turning them off also darkens the pictures it is painted into, down to moonlight.
// Returns { add(light, its colour in the dark, its strength in the dark), paint(material): it darkens too, dims(root,
// but not in these): everything in it does, set(on, atOnce), move(dt) }
// userData.own: a material with a switch of its own, which stays bright while its colour says it is on.
export function buildHouseLights() {
  const level = { value: 1 }, lights = [], glimmer = new THREE.Color();
  let wanted = 1;
  // `level` is shared by every material, so nothing is compiled again when it changes
  const inTheDark = shader => {
    shader.uniforms.house = level;
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'uniform float house;\nvoid main() {')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= mix(.25, 1., house);')
      .replace('#include <colorspace_fragment>', `
        #ifndef REALLY_LIT
        {
          float lit = house;
          #ifdef OWN_SWITCH
            float power = diffuse.r;
            #ifdef USE_COLOR
              power *= vColor.r;
            #endif
            lit = max(house, step(.5, power));
          #endif
          #ifdef A_GLOW
            #ifdef OWN_SWITCH
              lit = max(lit, .3);  // the neon's cold tubes, just to be seen
            #endif
            gl_FragColor.rgb *= lit;
          #else  // bright and dark come close together, or the pools of light would still show
            float seen = dot(gl_FragColor.rgb, vec3(.3, .6, .1));
            gl_FragColor.rgb = mix(mix(gl_FragColor.rgb, vec3(seen), .5) * vec3(.42, .5, .8) / (1. + 30. * seen), gl_FragColor.rgb, lit);
          #endif
        }
        #endif
        #include <colorspace_fragment>`);
  };
  const paint = material => {
    if (material.onBeforeCompile === inTheDark) return;
    const defines = { ...material.defines };
    if (material.isMeshLambertMaterial || material.isMeshPhongMaterial || material.isMeshStandardMaterial) defines.REALLY_LIT = '';  // by the real lights
    if (material.blending === THREE.AdditiveBlending) defines.A_GLOW = '';
    if (material.userData.own) defines.OWN_SWITCH = '';
    Object.assign(material, { defines, onBeforeCompile: inTheDark, needsUpdate: true });
  };
  const show = () => {
    for (const { light, bright, colour, dark, strength } of lights) {
      light.intensity = strength + (bright - strength) * level.value;
      light.color.copy(glimmer.copy(dark).lerp(colour, level.value));
    }
  };
  return {
    add(light, dark = light.color, strength = 0) {
      lights.push({ light, bright: light.intensity, colour: light.color.clone(), dark: new THREE.Color(dark), strength });
      show();
    },
    paint,
    dims(root, except = []) {
      if (except.includes(root)) return;
      for (const each of [root.material ?? []].flat()) paint(each);
      for (const child of root.children) this.dims(child, except);
    },
    set(on, atOnce) {
      wanted = on ? 1 : 0;
      if (atOnce) { level.value = wanted; show(); }
    },
    move(dt) {
      if (level.value === wanted) return;
      level.value += (wanted - level.value) * (1 - Math.exp(-7 * dt));
      if (Math.abs(wanted - level.value) < .002) level.value = wanted;
      show();
    },
  };
}

// A strip along the back of the record unit, shining on the wall round it. unit: { x, wide, top } of the unit.
// Returns shine(dt, colour or null)
export function buildWallLights({ scene, drawn, ROOM }, unit) {
  const REACH = 7, PIXELS = 24, w = unit.wide + REACH * 2, h = unit.top - ROOM.floor + REACH;
  const wash = drawn(Math.round(w * PIXELS), Math.round(h * PIXELS), (c, across, down) => {
    const picture = c.createImageData(across, down);
    for (let py = 0; py < down; py++) for (let px = 0; px < across; px++) {
      const x = px / PIXELS - w / 2, y = REACH - py / PIXELS;  // from the middle of the unit's top edge
      const away = Math.hypot(Math.max(0, Math.abs(x) - unit.wide / 2), Math.max(0, y));
      let light = .8 * Math.exp(-away / 1.9) * Math.max(0, 1 - away / REACH);
      if ((unit.x + x - ROOM.door) % 2.2 < .1) light *= .4;  // the gaps between the wall's boards
      const at = (py * across + px) * 4;
      picture.data[at] = picture.data[at + 1] = picture.data[at + 2] = 255;
      picture.data[at + 3] = light * 255 + Math.random() - .5;  // (the noise hides steps in the fade)
    }
    c.putImageData(picture, 0, 0);
  });
  const lit = options => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, ...options });
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(w, h), lit({ map: wash, blending: THREE.AdditiveBlending }));
  wall.position.set(unit.x, unit.top + REACH - h / 2, ROOM.left + .03);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(unit.wide - .3, .07, .07), lit());
  strip.position.set(unit.x, unit.top + .035, ROOM.left + .07);
  scene.add(wall, strip);

  const fade = fader(), white = new THREE.Color(0xffffff);
  return (dt, colour) => {
    fade.move(dt, colour);
    wall.visible = strip.visible = fade.amount > 0;
    wall.material.color.copy(fade.colour);
    strip.material.color.copy(fade.colour).lerp(white, .15);
    wall.material.opacity = strip.material.opacity = fade.amount;
  };
}
