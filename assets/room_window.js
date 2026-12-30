// The window in the right wall, and what the weather is doing outside. The sky is worked out from the direction you
// look in, so it stays far away as you move. To add conditions, add an entry to SKIES and call show() with its name.
export const WINDOW = { x: 13, y: 7.9, w: 10, h: 9.6 };

export const SKIES = {
  starry: { title: 'A starry night', top: 0x040818, low: 0x1f3a68, haze: 0x6a6a8a, land: 0x03050a, light: 0x7f9fe0,
            stars: 1, moon: 1, milky: 1 },  // stars, moon, milky (way): how strong, 0 for none
};

const SKY = `
  uniform vec3 top, low, haze, land; uniform float stars, moon, milky, time; varying vec3 at;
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
    bright *= min(1., size * size * 3. / (blur * blur)) * (.85 + .15 * sin(time * (.5 + luck * 9.) + luck * 90.));
    return mix(vec3(1., .82, .62), vec3(.72, .84, 1.), hash(cell + 5.3)) * bright * exp(-far * far);
  }
  void main() {
    vec3 way = normalize(at - cameraPosition);
    vec2 p = vec2(atan(way.x, way.z), asin(way.y) + .13);  // across, and up from a horizon a little below you
    float high = clamp(p.y / .45, 0., 1.);
    vec3 colour = mix(low, top, pow(high, .55)) + haze * .28 * exp(-max(p.y, 0.) * 22.);
    float band = exp(-pow((p.y - .27 - p.x * .55) / .1, 2.)), dust = cloud(p * 9.);
    colour += milky * band * vec3(.10, .115, .17) * smoothstep(.25, .8, dust);
    float clear = stars * smoothstep(.0, .12, p.y);
    colour += clear * 1.5 * (starsIn(p, 34., .34, .0016) + starsIn(p + 4., 80., .3, .0009) * .8
            + starsIn(p + 9., 170., .16 + .5 * milky * band, .0005) * .6);
    vec2 toMoon = p - vec2(-.13, .30);
    float disc = length(toMoon), edge = fwidth(disc) + .0004;
    float lit = smoothstep(.026 + edge, .026 - edge, disc) * smoothstep(.024 - edge, .024 + edge, length(toMoon - vec2(.012, .006)));
    colour = mix(colour, vec3(1., .94, .8) * (.82 + .18 * cloud(p * 70.)), moon * lit);
    colour += moon * vec3(.5, .56, .7) * (.22 * exp(-disc * 26.) + .05 * exp(-disc * 7.)) * (1. - lit);
    float far = .034 + .011 * sin(p.x * 9. + 1.) + .007 * sin(p.x * 23.), near = .012 + .010 * sin(p.x * 6. + 4.) + .004 * noise(vec2(p.x * 160., 1.));
    float soft = fwidth(p.y);
    colour = mix(colour, mix(land, low, .22), smoothstep(far + soft, far - soft, p.y));
    colour = mix(colour, land, smoothstep(near + soft, near - soft, p.y));
    vec2 house = floor(p * vec2(150., 210.)), inside = fract(p * vec2(150., 210.));  // a few lit houses far away
    if (p.y < near - .004 && p.y > -.05 && hash(house + 2.) > .982) colour += vec3(1., .55, .2) * .7 * exp(-pow(length(inside - .5) * 4.5, 2.));
    gl_FragColor = vec4(colour + vec3(.002, .001, .0005), 1.);  // a trace of the room in the glass
    #include <colorspace_fragment>
    gl_FragColor.rgb += (hash(gl_FragCoord.xy) - .5) / 128.;  // no steps in the fades
  }`;

// Returns { group, sky (the conditions now), show(name of one of SKIES), drift(seconds) }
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

  const uniforms = { time: { value: 0 } };
  for (const name of ['top', 'low', 'haze', 'land']) uniforms[name] = { value: new THREE.Color() };
  for (const name of ['stars', 'moon', 'milky']) uniforms[name] = { value: 0 };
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

  const outside = { group, sky: null, drift(seconds) { uniforms.time.value = seconds; }, show(name) {
    const sky = outside.sky = SKIES[name];
    for (const colour of ['top', 'low', 'haze', 'land']) uniforms[colour].value.set(sky[colour]);
    for (const amount of ['stars', 'moon', 'milky']) uniforms[amount].value = sky[amount];
    shine.material.color.set(sky.light);
  } };
  outside.show('starry');
  return outside;
}
