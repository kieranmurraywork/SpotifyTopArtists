// The window in the right wall, and what the weather is doing outside. The sky is worked out from the direction you
// look in, so it stays far away as you move. To add conditions, add an entry to SKIES and call show() with its name.
export const WINDOW = { x: 13, y: 7.9, w: 10, h: 9.6 };

export const SKIES = {
  city: { title: 'A starry night over the city', top: 0x040818, low: 0x24365e, haze: 0xb0704a, land: 0x04060c, light: 0x7f9fe0,
          stars: 1, moon: 1, milky: .7, city: 1 },
  hills: { title: 'A starry night', top: 0x040818, low: 0x1f3a68, haze: 0x6a6a8a, land: 0x03050a, light: 0x7f9fe0,
           stars: 1, moon: 1, milky: 1, city: 0 },  // stars, moon, milky (way): how strong, 0 for none; city: 1, or 0 for open country
};

const AMOUNTS = ['stars', 'moon', 'milky', 'city'];
const SKY = `
  uniform vec3 top, low, haze, land; uniform float stars, moon, milky, city, time, flight; uniform vec4 streak; varying vec3 at;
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
    float lit = step(1. - busy, lamp) * pane.x * pane.y * step(p.y, body - .004) * step(middle, .43) * (.35 + .65 * hash(cell + id));
    vec3 tint = mix(vec3(1., .62, .28), vec3(.75, .86, 1.), step(.86, hash(cell + 11. + id)));
    vec3 colour = mix(behind, wall, solid) + tint * lit * shine * solid;
    if (kind > .74) colour += vec3(1., .12, .08) * exp(-pow(length(vec2((x - .5) / many, p.y - mast)) / max(.0018, px.y), 2.)) * (.65 + .35 * sin(time * 1.5 + id * 2.));  // a red light on the mast
    return colour;
  }
  void main() {
    vec3 way = normalize(at - cameraPosition);
    vec2 p = vec2(atan(way.x, way.z), asin(way.y) + .085);  // across, and up from a horizon a little below you
    float high = clamp(p.y / .45, 0., 1.);
    vec3 colour = mix(low, top, pow(high, .55)) + haze * .28 * exp(-max(p.y, 0.) * 22.);
    float band = exp(-pow((p.y - .23 - p.x * .55) / .1, 2.)), dust = cloud(p * 9.);
    colour += milky * band * vec3(.10, .115, .17) * smoothstep(.25, .8, dust);
    float clear = stars * smoothstep(.0, .12, p.y);
    colour += clear * 1.5 * (starsIn(p, 34., .34, .0016) + starsIn(p + 4., 80., .3, .0009) * .8
            + starsIn(p + 9., 170., .16 + .5 * milky * band, .0005) * .6);
    vec2 toMoon = p - vec2(-.13, .265);
    float disc = length(toMoon), edge = fwidth(disc) + .0004;
    float lit = smoothstep(.026 + edge, .026 - edge, disc) * smoothstep(.024 - edge, .024 + edge, length(toMoon - vec2(.012, .006)));
    colour = mix(colour, vec3(1., .94, .8) * (.82 + .18 * cloud(p * 70.)), moon * lit);
    colour += moon * vec3(.5, .56, .7) * (.22 * exp(-disc * 26.) + .05 * exp(-disc * 7.)) * (1. - lit);
    vec2 px = fwidth(p);
    if (flight > 0.) {  // a shooting star: streak is where it starts and how far it goes, flight 0 to 1 along it
      vec2 head = streak.xy + streak.zw * flight, back = -streak.zw * min(flight, .45), here = p - head;
      float down = clamp(dot(here, back) / dot(back, back), 0., 1.), wide = max(.0011 * (1. - .7 * down), px.y * .8);
      float off = length(here - back * down) / wide;
      colour += vec3(.9, .95, 1.) * 1.3 * exp(-off * off) * pow(1. - down, 1.6) * smoothstep(0., .15, flight) * smoothstep(1., .7, flight);
    }
    if (city > .5) {
      colour += haze * .16 * exp(-max(p.y, 0.) * 9.);  // streetlight on the air
      colour = row(colour, p, px, 27., .055, .165, 2., mix(land, low, .5), vec2(8., 215.), .35);
      colour = row(colour, p, px, 17., .03, .20, 5., mix(land, low, .24), vec2(11., 175.), .6);
      colour = row(colour, p, px, 11., -.02, .06, 8., land, vec2(13., 140.), .8);
    } else {
      float far = .034 + .011 * sin(p.x * 9. + 1.) + .007 * sin(p.x * 23.), near = .012 + .010 * sin(p.x * 6. + 4.) + .004 * noise(vec2(p.x * 160., 1.));
      float soft = fwidth(p.y);
      colour = mix(colour, mix(land, low, .22), smoothstep(far + soft, far - soft, p.y));
      colour = mix(colour, land, smoothstep(near + soft, near - soft, p.y));
      vec2 house = floor(p * vec2(150., 210.)), inside = fract(p * vec2(150., 210.));  // a few lit houses far away
      if (p.y < near - .004 && p.y > -.05 && hash(house + 2.) > .982) colour += vec3(1., .55, .2) * .7 * exp(-pow(length(inside - .5) * 4.5, 2.));
    }
    gl_FragColor = vec4(colour + vec3(.002, .001, .0005), 1.);  // a trace of the room in the glass
    #include <colorspace_fragment>
    gl_FragColor.rgb += (hash(gl_FragCoord.xy) - .5) / 128.;  // no steps in the fades
  }`;

// Returns { group, sky (the conditions now), show(name of one of SKIES), drift(seconds, camera): what moves by itself,
// at its own pace and never with the music (Spotify's rules) }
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
  for (const name of ['top', 'low', 'haze', 'land']) uniforms[name] = { value: new THREE.Color() };
  for (const name of AMOUNTS) uniforms[name] = { value: 0 };
  add(new THREE.PlaneGeometry(w, h), new THREE.ShaderMaterial({ uniforms, fragmentShader: SKY,
    vertexShader: 'varying vec3 at; void main() { vec4 place = modelMatrix * vec4(position, 1.); at = place.xyz; gl_Position = projectionMatrix * viewMatrix * place; }' }), 0, 0, .06);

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

  const outside = { group, sky: null, drift(seconds, camera) { uniforms.time.value = seconds; if (outside.sky.stars) shoot(seconds, camera); }, show(name) {
    const sky = outside.sky = SKIES[name];
    for (const colour of ['top', 'low', 'haze', 'land']) uniforms[colour].value.set(sky[colour]);
    for (const amount of AMOUNTS) uniforms[amount].value = sky[amount];
    shine.material.color.set(sky.light);
  } };
  outside.show('city');
  return outside;
}
