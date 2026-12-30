// The window in the right wall, and what it is like outside: the time of day (by the clock, or always night) over
// the city or the hills, clear, raining or snowing. The sky is worked out from the direction you look in, so it stays far away as you move.
export const WINDOW = { x: 13, y: 7.9, w: 10, h: 9.6 };

// The times of day blend into each other. stars, moon, milky (way), clouds: how strong; lamps: how many windows are
// lit; sun: daylight on the buildings; shine: how strongly its light falls on the wall round the window
const TIMES = {
  night: { top: 0x040818, low: 0x24365e, haze: 0xb0704a, land: 0x04060c, light: 0x7f9fe0, stars: 1, moon: 1, milky: .7, clouds: 0, lamps: 1, sun: 0, shine: .16 },
  dawn: { top: 0x24406e, low: 0xd98f7c, haze: 0xffb478, land: 0x15182a, light: 0xe0a090, stars: .12, moon: .25, milky: 0, clouds: .35, lamps: .45, sun: .3, shine: .2 },
  day: { top: 0x2a66b4, low: 0x9cc3e6, haze: 0xdfe8f0, land: 0x39465a, light: 0xc4dcff, stars: 0, moon: 0, milky: 0, clouds: .8, lamps: .06, sun: 1, shine: .3 },
  dusk: { top: 0x1c2252, low: 0xc4604e, haze: 0xff9048, land: 0x0c0d1a, light: 0xe08a6a, stars: .2, moon: .6, milky: 0, clouds: .4, lamps: .85, sun: .15, shine: .2 },
};
const NAMES = { clear: { night: 'A starry night', dawn: 'Dawn', day: 'Daytime', dusk: 'Dusk' },
                rain: { night: 'A rainy night', dawn: 'A rainy dawn', day: 'A rainy day', dusk: 'A rainy dusk' },
                snow: { night: 'A snowy night', dawn: 'A snowy dawn', day: 'A snowy day', dusk: 'A snowy dusk' } };
const COLOURS = ['top', 'low', 'haze', 'land', 'light'];

// What a moment looks like: { from, to (of TIMES), part (0 to 1 of the way), late (0 to 1: how far into the late
// evening) }. Sunrise and sunset go with the seasons, about right for the UK.
export function skyAt(date) {
  const hour = date.getHours() + date.getMinutes() / 60, day = (date - new Date(date.getFullYear(), 0, 1)) / 864e5;
  const winter = Math.cos((day + 10) / 365 * 2 * Math.PI), rise = 6.4 + 1.7 * winter, set = 18.6 - 2.7 * winter;
  const stops = [[rise - 1.2, 'night'], [rise, 'dawn'], [rise + 1.4, 'day'], [set - 1.2, 'day'], [set + .1, 'dusk'], [set + 1.5, 'night']];
  const late = hour >= 22 ? Math.min(1, (hour - 22) / 1.5) : hour < rise - 1.2 ? 1 : 0;
  const next = stops.findIndex(([at]) => hour < at);
  if (next <= 0) return { from: 'night', to: 'night', part: 0, late };
  const [start, from] = stops[next - 1], [end, to] = stops[next];
  return { from, to, part: (hour - start) / (end - start), late };
}

const AMOUNTS = ['stars', 'moon', 'milky', 'clouds', 'lamps', 'sun'];
const SKY = `
  uniform vec3 top, low, haze, land; uniform float stars, moon, milky, clouds, lamps, sun, city, rain, snow, time, flight; uniform vec4 streak; varying vec3 at; varying vec2 pane;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float cloud(vec2 p) { return .5 * noise(p) + .25 * noise(p * 2.1 + 7.) + .15 * noise(p * 4.3 + 3.) + .1 * noise(p * 8.7); }
  vec3 starsIn(vec2 p, float many, float often, float size) {  // at most one to a square of a grid, many to a radian
    vec2 cell = floor(p * many), seat = cell + .2 + .6 * vec2(hash(cell + 3.1), hash(cell + 8.7));
    float luck = hash(cell);
    if (luck > often) return vec3(0);
    float bright = pow(hash(cell + 1.7), 3.) * .9 + .1, blur = max(size, length(fwidth(p)) * .75);
    float far = length(p - seat / many) / blur;
    bright *= min(1., size * size * 3. / (blur * blur)) * (.72 + .28 * sin(time * (.7 + 2.6 * hash(cell + 6.1)) + luck * 90.));  // a light twinkle, each at its own pace
    return mix(vec3(1., .82, .62), vec3(.72, .84, 1.), hash(cell + 5.3)) * bright * exp(-far * far);
  }
  // What snow looks like in this light
  vec3 white() { return mix(low, vec3(dot(low, vec3(.25, .55, .2))), .25) * 1.25 + haze * .035 + vec3(.055, .065, .085) + .22 * sun; }
  // Falling flakes, at most one to a square of a grid, many to a radian. They sway as they come down
  float flakes(vec2 p, vec2 px, float many, float speed, float size, float seed) {
    p += vec2(sin(time * .23 + seed) * .006 + time * speed * .22, time * speed);
    vec2 cell = floor(p * many);
    float luck = hash(cell + seed);
    vec2 seat = vec2(.3 + .4 * hash(cell + seed + 3.1) + .14 * sin(time * (.5 + luck) + luck * 40.), .25 + .5 * hash(cell + seed + 8.7));
    size *= .6 + .6 * hash(cell + seed + 5.);
    float blur = max(size, length(px) * .7), far = length(fract(p * many) - seat) / many / blur;
    return step(luck, .62) * exp(-far * far * 1.6) * min(1., size * size / (blur * blur));
  }
  // A row of buildings in front of 'behind': many to a radian, between two heights, with a grid of windows, some lit
  vec3 row(vec3 behind, vec2 p, vec2 px, float many, float least, float tall, float seed, vec3 wall, vec2 grid, float shine) {
    float along = p.x * many + seed, id = floor(along), x = fract(along), luck = hash(vec2(id, seed)), kind = hash(vec2(id, seed + 4.));
    float middle = abs(x - .5), blurX = px.x * many + 1e-5, top = least + (tall - least) * luck * luck;
    float body = top - (kind > .5 ? smoothstep(-blurX, blurX, middle - .3) * top * .16 : 0.);  // some are stepped
    body -= smoothstep(-blurX, blurX, middle - .46) * top * .45;                                 // gaps between them
    float mast = kind > .74 ? top + .028 : 0.;
    float solid = smoothstep(body + px.y, body - px.y, p.y);
    solid = max(solid, smoothstep(mast + px.y, mast - px.y, p.y) * smoothstep(.012 + blurX, .012, middle) * .8);
    vec2 at = vec2(x * grid.x, p.y * grid.y), cell = floor(at), inside = abs(fract(at) - .5), blur = vec2(px.x * many * grid.x, px.y * grid.y);
    vec2 room = cell + vec2(id * 17.3, seed * 3.1);
    float lamp = hash(room + floor(time / (70. + 160. * hash(room + 1.)) + hash(room + 2.)) * .37), busy = .14 + .3 * hash(vec2(id, seed + 9.));
    vec2 pane = smoothstep(vec2(.3) + blur, vec2(.3) - blur, inside) * step(max(blur.x, blur.y), 1.);
    float lit = step(1. - busy * lamps, lamp) * pane.x * pane.y * step(p.y, body - .004) * step(middle, .43) * (.35 + .65 * hash(cell + id));
    vec3 tint = mix(vec3(1., .62, .28), vec3(.75, .86, 1.), step(.86, hash(cell + 11. + id)));
    float glass = pane.x * pane.y * step(p.y, body - .004) * step(middle, .43) * sun;  // by day you see the panes
    vec3 colour = mix(behind, wall * (.75 + .5 * luck * sun + .25 * (1. - sun)) * (1. - .35 * glass), solid) + tint * lit * shine * solid;
    if (kind > .74) colour += (1. - .8 * sun) * vec3(1., .12, .08) * exp(-pow(length(vec2((x - .5) / many, p.y - mast)) / max(.0018, px.y), 2.)) * (.65 + .35 * sin(time * 1.5 + id * 2.));  // a red light on the mast
    float deep = .07 / many;  // snow on the roofs
    if (snow > 0.) colour = mix(colour, white() * (.8 + .2 * shine), snow * smoothstep(body + px.y, body - px.y, p.y) * smoothstep(body - deep - px.y, body - deep + px.y, p.y));
    return colour;
  }
  // Drops on the glass. g: where on it, in units. Returns how far each bends what is behind it (xy) and how much of
  // the glass here is drop (z)
  vec3 running(vec2 g, float seed) {  // drops that gather, then run down leaving a trail
    vec2 many = vec2(1.7, .42);  // to a unit
    float column = floor(g.x * many.x + seed), fall = g.y * many.y + time * .035 + hash(vec2(column, seed)) * 7.;
    vec2 cell = vec2(column, floor(fall)), f = vec2(fract(g.x * many.x + seed), fract(fall));
    float luck = hash(cell + seed), t = fract(time * (.045 + .05 * luck) + luck * 9.);
    if (luck < .25) return vec3(0);
    float slide = .92 - .84 * (.25 * t + .75 * smoothstep(.35, .95, t)), there = smoothstep(0., .12, t) * smoothstep(1., .93, t);
    float bend = .5 + (luck - .5) * .5 + .05 * sin(g.y * 5. + luck * 40.) + .03 * sin(g.y * 11.);
    vec2 off = (f - vec2(bend, slide)) / many;
    off.y *= off.y > 0. ? .62 : 1.;  // longer above, like a tear
    float size = .07 + .04 * hash(cell + 4.), away = length(off) / size, drop = smoothstep(1., .75, away) * there;
    float up = off.y / .62, left = smoothstep(.8 / many.y * (.93 - slide), 0., up) * step(0., up) * there;  // the trail, drying from the top
    float beads = smoothstep(.045 * left, .018 * left, length(vec2(off.x, (fract(g.y * 6.) - .5) / 6.)));
    float trail = smoothstep(.045, .02, abs(off.x)) * left;
    return vec3(off / size * drop + vec2(off.x * 11., 0.) * trail * .5, max(drop, max(beads * step(.01, left), trail * .6)));
  }
  vec3 resting(vec2 g) {  // small ones that come and go
    vec2 cell = floor(g * 5.5), seat = .25 + .5 * vec2(hash(cell + 21.), hash(cell + 37.)), off = (fract(g * 5.5) - seat) / 5.5;
    float luck = hash(cell + 11.), t = fract(time * .03 + luck * 17.), size = (.018 + .036 * luck * luck) * smoothstep(0., .25, t) * smoothstep(1., .85, t) + 1e-4;
    float drop = smoothstep(1., .7, length(off) / size) * step(.5, luck);
    return vec3(off / size * drop, drop);
  }
  void main() {
    vec3 way = normalize(at - cameraPosition);
    vec2 p = vec2(atan(way.x, way.z), asin(way.y) + .085);  // across, and up from a horizon a little below you
    vec2 px = fwidth(p), grain = fwidth(pane);
    vec3 wet = vec3(0);
    if (rain > 0.) {
      wet = running(pane, 1.3);
      vec3 more = running(pane * 1.45 + 3.7, 5.1), rest = resting(pane);
      if (more.z > wet.z) wet = more;
      if (rest.z > wet.z) wet = rest;
      wet *= rain * smoothstep(.09, .03, max(grain.x, grain.y));  // too small to see from far away
      p -= wet.xy * .10;                                         // each drop is a lens
      px += rain * mix(.0034, .0016, wet.z);                       // and the glass between them is misty
    }
    float high = clamp(p.y / .45, 0., 1.);
    vec3 colour = mix(low, top, pow(high, .55)) + haze * .28 * exp(-max(p.y, 0.) * 22.);
    // (each part only if it is in the sky now: they are what takes the time)
    if (milky > 0.) {
      float band = exp(-pow((p.y - .23 - p.x * .55) / .1, 2.));
      if (band > .02) colour += milky * band * vec3(.10, .115, .17) * smoothstep(.25, .8, cloud(p * 9.));
    }
    if (rain > 0.) colour = mix(colour, mix(low, top, .45) * (.55 + .75 * cloud(vec2(p.x * 3.5 + time * .006, p.y * 8.))), rain * .9);
    if (snow > 0.) colour = mix(colour, mix(low, top, .3) * (.8 + .5 * cloud(vec2(p.x * 3. + time * .004, p.y * 7.))) + haze * .03, snow * .9);
    float clear = 1.;
    if (clouds > 0.) {  // lit by whatever is low in the sky
      float puffs = smoothstep(.45, .85, cloud(vec2(p.x * 5. + time * .002, p.y * 13.)));
      colour = mix(colour, mix(low, haze, .7) * (.75 + .5 * sun), clouds * puffs * smoothstep(.0, .1, p.y) * .75);
      clear = 1. - puffs * clouds;
    }
    if (stars > 0.) colour += stars * clear * smoothstep(.0, .12, p.y) * 1.5 * (starsIn(p, 34., .34, .0016) + starsIn(p + 4., 80., .3, .0009) * .8
                            + starsIn(p + 9., 170., .2, .0005) * .6);
    if (moon > 0.) {
      vec2 toMoon = p - vec2(-.13, .265);
      float disc = length(toMoon), edge = length(px) * .7 + .0004;
      float lit = smoothstep(.026 + edge, .026 - edge, disc) * smoothstep(.024 - edge, .024 + edge, length(toMoon - vec2(.012, .006)));
      if (disc < .03) colour = mix(colour, vec3(1., .94, .8) * (.82 + .18 * cloud(p * 70.)), moon * lit);
      colour += moon * vec3(.5, .56, .7) * (.22 * exp(-disc * 26.) + .05 * exp(-disc * 7.)) * (1. - lit);
    }
    if (flight > 0.) {  // a shooting star: streak is where it starts and how far it goes, flight 0 to 1 along it
      vec2 head = streak.xy + streak.zw * flight, back = -streak.zw * min(flight, .45), here = p - head;
      float down = clamp(dot(here, back) / dot(back, back), 0., 1.), wide = max(.0011 * (1. - .7 * down), px.y * .8);
      float off = length(here - back * down) / wide;
      colour += vec3(.9, .95, 1.) * 1.3 * exp(-off * off) * pow(1. - down, 1.6) * smoothstep(0., .15, flight) * smoothstep(1., .7, flight);
    }
    vec3 town = colour;
    if (city > 0.) {
      town += haze * .16 * exp(-max(p.y, 0.) * 9.);  // streetlight on the air
      town = row(town, p, px, 27., .055, .165, 2., mix(land, low, .5), vec2(8., 215.), .35);
      town = row(town, p, px, 17., .03, .20, 5., mix(land, low, .24), vec2(11., 175.), .6);
      town = row(town, p, px, 11., -.02, .06, 8., land, vec2(13., 140.), .8);
    }
    if (city < 1.) {
      float far = .034 + .011 * sin(p.x * 9. + 1.) + .007 * sin(p.x * 23.), near = .012 + .010 * sin(p.x * 6. + 4.) + .004 * noise(vec2(p.x * 160., 1.));
      float soft = px.y;
      vec3 fields = land;
      if (snow > 0.) {  // white, with hollows and clumps of dark trees
        float down = near - p.y, woods = smoothstep(.50, .72, noise(p * vec2(21., 80.) + 3.)) * smoothstep(.40, .62, noise(p * vec2(430., 300.)));
        fields = white() * (.62 + .5 * cloud(p * vec2(9., 34.)) + .25 * exp(-down * 60.));
        fields = mix(fields, land * 1.4 + white() * .12, woods * .8);
      }
      colour = mix(colour, mix(mix(land, low, .22), white() * .72, snow * .9), smoothstep(far + soft, far - soft, p.y));
      colour = mix(colour, mix(land, fields, snow), smoothstep(near + soft, near - soft, p.y));
      vec2 house = floor(p * vec2(150., 210.)), inside = fract(p * vec2(150., 210.));  // a few lit houses far away
      if (p.y < near - .004 && p.y > -.05 && hash(house + 2.) > 1. - .018 * lamps) colour += vec3(1., .55, .2) * .7 * exp(-pow(length(inside - .5) * 4.5, 2.));
    }
    colour = mix(colour, town, city);
    if (rain > 0.) {
      float sheet = noise(vec2(p.x * 260. + p.y * 30., p.y * 7. + time * 11.));  // rain falling outside
      colour += rain * smoothstep(.8, 1., sheet) * (low + haze * .2) * .10;
      vec2 bent = wet.xy;
      colour = mix(colour, low * .7 + haze * .16, .16 * rain * (1. - wet.z));     // the mist,
      colour *= 1. - .34 * smoothstep(.45, 1., length(bent)) * wet.z;              // darker at a drop's rim,
      colour += (low + haze * .5 + .22) * .9 * wet.z * exp(-dot(bent - vec2(-.3, .42), bent - vec2(-.3, .42)) * 22.);  // a glint on it
    }
    if (snow > 0.) {
      vec3 flake = white() * 1.2 + .09;
      float falling = .45 * flakes(p, px, 75., .016, .0011, 1.) + .6 * flakes(p, px, 44., .024, .0016, 4.) + .8 * flakes(p, px, 25., .034, .0024, 9.)
                    + .9 * flakes(p, px, 12., .050, .0038, 15.);
      colour = mix(colour, flake, snow * min(1., falling));
      // what has settled against the glass, on the frame and on both bars: deeper in the corners
      float up = pane.y + SILL, third = SILL * 2. / 3., foot = up < third ? 0. : up < third * 2. ? third + .08 : third * 2. + .08;
      float corner = abs(abs(pane.x) - ACROSS * .5) / (ACROSS * .5);  // 0 in the middle of a pane, 1 at its sides
      float heap = (.16 + .30 * corner * corner * corner + .07 * noise(vec2(pane.x * 2.3 + foot * 9., 3.)) + .02 * noise(vec2(pane.x * 14., foot))) * (foot > 0. ? .6 : 1.);
      float settled = smoothstep(heap + grain.y, heap - grain.y, up - foot);
      colour = mix(colour, flake * (.72 + .28 * smoothstep(0., heap, up - foot)) + vec3(.03, .018, .008), snow * settled);  // with a little of the lamplight in here on it
    }
    gl_FragColor = vec4(colour + vec3(.002, .001, .0005), 1.);  // a trace of the room in the glass
    #include <colorspace_fragment>
    gl_FragColor.rgb += (hash(gl_FragCoord.xy) - .5) / 128.;  // no steps in the fades
  }`;

// Returns { group, frame (its materials), title (what it is like now), late, choose({ time: 'clock' or 'night', view: 'city' or 'hills', weather: 'clear', 'rain' or 'snow' }),
// update(dt), and drift(seconds, camera): what moves by itself, at its own pace and never with the music (Spotify's rules) }
export function buildWindow({ THREE, scene, drawn, ROOM }) {
  const { w, h } = WINDOW, group = new THREE.Group();
  group.position.set(WINDOW.x, WINDOW.y, ROOM.right);
  group.rotation.y = Math.PI;  // facing into the room
  scene.add(group);
  const plain = options => new THREE.MeshBasicMaterial(options);
  const add = (shape, material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(shape, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };

  const uniforms = { time: { value: 0 }, flight: { value: 0 }, streak: { value: new THREE.Vector4() } };
  for (const name of COLOURS) uniforms[name] = { value: new THREE.Color() };
  uniforms.city = { value: 1 };
  uniforms.rain = { value: 0 };
  uniforms.snow = { value: 0 };
  for (const name of AMOUNTS) uniforms[name] = { value: 0 };
  add(new THREE.PlaneGeometry(w, h), new THREE.ShaderMaterial({ uniforms, fragmentShader: SKY, defines: { SILL: (h / 2).toFixed(3), ACROSS: (w / 2).toFixed(3) },
    vertexShader: 'varying vec3 at; varying vec2 pane; void main() { pane = position.xy; vec4 place = modelMatrix * vec4(position, 1.); at = place.xyz; gl_Position = projectionMatrix * viewMatrix * place; }' }), 0, 0, .06);

  // its light on the wall round it
  const shine = add(new THREE.PlaneGeometry(w * 2.1, h * 2.1), plain({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: .16,
    map: drawn(128, 128, (c, size) => {
      const g = c.createRadialGradient(size / 2, size / 2, size * .16, size / 2, size / 2, size / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.45, 'rgba(255,255,255,.3)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(0, 0, size, size);
    }) }), 0, 0, .03);

  // the frame: dark wood, a shade lighter where the lamps catch it, with bars across the glass
  const wood = [0x3a1c0f, 0x3a1c0f, 0x4a2614, 0x241008, 0x552c17, 0x241008].map(color => plain({ color }));
  const bar = (across, up, deep, x, y) => add(new THREE.BoxGeometry(across, up, deep), wood, x, y, deep / 2);
  for (const side of [-1, 1]) {
    bar(.6, h + 1.2, .55, side * (w / 2 + .3), 0);
    bar(w, .6, .55, 0, side * (h / 2 + .3));
  }
  bar(.24, h, .3, 0, 0);
  for (const y of [-h / 6, h / 6]) bar(w, .16, .24, 0, y);
  bar(w + 2, .35, 1.1, 0, -h / 2 - .75);  // the sill

  // Every so often a shooting star crosses the part of the sky you can see from where you are
  const FLIGHT = 1.1;  // seconds
  let next = null;
  function shoot(seconds, camera) {
    next ??= seconds + 8 + Math.random() * 15;
    if (seconds < next) return;
    const { flight, streak } = uniforms;
    if (flight.value === 0) {
      const x = WINDOW.x - camera.position.x, y = WINDOW.y + h * .28 - camera.position.y, z = ROOM.right - camera.position.z;
      const away = Math.hypot(x, y, z), seen = Math.min(.5, w * z / (away * away)), way = Math.random() < .5 ? -1 : 1;  // seen: how wide the window looks
      streak.value.set(Math.atan2(x, z) - way * seen * (.1 + Math.random() * .3), Math.asin(y / away) + .085 + (Math.random() - .3) * .06,
                       way * seen * (.35 + Math.random() * .25), -(.03 + Math.random() * .06));
    }
    flight.value = (seconds - next) / FLIGHT;
    if (flight.value < 1) { flight.value = Math.max(flight.value, 1e-4); return; }
    flight.value = 0;
    next = seconds + 20 + Math.random() * 40;
  }

  // `now` fades towards what it should be, so neither the hours nor a choice make it jump
  const colours = Object.fromEntries(Object.entries(TIMES).map(([name, time]) => [name, Object.fromEntries(COLOURS.map(each => [each, new THREE.Color(time[each])]))]));
  const wanted = new THREE.Color(), chosen = { time: 'clock', view: 'city', weather: 'clear' }, grey = new THREE.Color();
  let settled = false;
  const outside = {
    group, title: '', late: 0, frame: wood,
    now: () => new Date(),  // (a test can set another time)
    get raining() { return chosen.weather === 'rain'; },
    choose(what) { Object.assign(chosen, what); },
    update(dt) {
      const { from, to, part, late } = chosen.time === 'night' ? { from: 'night', to: 'night', part: 0, late: 0 } : skyAt(outside.now());
      const ease = settled ? 1 - Math.exp(-1.6 * dt) : 1, near = (value, goal) => (Math.abs(goal - value) < .002 ? goal : value + (goal - value) * ease);
      const goal = name => TIMES[from][name] + (TIMES[to][name] - TIMES[from][name]) * part;
      settled = true;
      const rain = outside.raining ? 1 : 0, snow = chosen.weather === 'snow' ? 1 : 0, covered = rain || snow;
      for (const name of COLOURS) {
        wanted.lerpColors(colours[from][name], colours[to][name], part);
        if (rain) wanted.lerp(grey.setScalar(wanted.r * .25 + wanted.g * .55 + wanted.b * .2), .55).multiplyScalar(.8);  // greyer and darker
        if (snow) wanted.lerp(grey.setScalar(wanted.r * .25 + wanted.g * .55 + wanted.b * .2), .45);
        uniforms[name].value.lerp(wanted, ease);
      }
      const UNSEEN = ['stars', 'moon', 'milky', 'clouds'];  // behind the rain or snow clouds
      for (const name of AMOUNTS) {
        uniforms[name].value = near(uniforms[name].value, name === 'lamps' ? Math.min(1, goal(name) + .3 * covered) * (1 - .5 * late) : covered && UNSEEN.includes(name) ? 0 : goal(name));
      }
      uniforms.rain.value = near(uniforms.rain.value, rain);
      uniforms.snow.value = near(uniforms.snow.value, snow);
      uniforms.city.value = near(uniforms.city.value, chosen.view === 'city' ? 1 : 0);
      shine.material.color.copy(uniforms.light.value);
      shine.material.opacity = near(shine.material.opacity, goal('shine') * (1 - .4 * rain));
      outside.late = near(outside.late, late);
      outside.title = `${NAMES[chosen.weather][part < .5 ? from : to]} over the ${chosen.view}`;
    },
    drift(seconds, camera) { uniforms.time.value = seconds; if (uniforms.stars.value > .5) shoot(seconds, camera); },
  };
  outside.update(0);
  return outside;
}
