// A stick of incense in a brass bowl, with a thin line of smoke curling up from it. The smoke drifts by itself:
// it doesn't follow the music (Spotify's rules).
const LONG = 2.3, TILT = .16;                 // the stick, and how far it leans (radians)
const SMOKE = { wide: 1.7, high: 4.6 };

// size: 1 is a stick nine inches long; body: how thick and strong the smoke is (more, to be seen from far away).
// Returns { group (put it where it should stand), tip (its glow, to flicker), smoke (its material), drift(time, camera) }
export function buildIncense({ THREE, scene, glow, seed = 0, size = 1, body = 1 }) {
  const group = new THREE.Group();
  group.scale.setScalar(size);
  const solid = (color, emissive) => new THREE.MeshLambertMaterial({ color, emissive });
  const add = (shape, material, x, y) => {
    const mesh = new THREE.Mesh(shape, material);
    mesh.position.set(x, y, 0);
    group.add(mesh);
    return mesh;
  };
  const bowl = [[0, 0], [.22, 0], [.2, .06], [.34, .2], [.36, .3], [.31, .3], [.27, .22], [0, .2]];
  add(new THREE.LatheGeometry(bowl.map(([r, y]) => new THREE.Vector2(r, y)), 28), solid(0xb98a44, 0x3a2208), 0, 0).material.side = THREE.DoubleSide;
  add(new THREE.CircleGeometry(.29, 24), solid(0x8a8078, 0x1c1815), 0, .24).rotation.x = -Math.PI / 2;  // ash

  const end = { x: Math.sin(TILT) * LONG, y: .2 + Math.cos(TILT) * LONG };
  add(new THREE.CylinderGeometry(.028, .02, LONG, 8), solid(0x6a4428, 0x24140a), end.x / 2, .2 + (end.y - .2) / 2).rotation.z = -TILT;
  add(new THREE.SphereGeometry(.042, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff7a35 }), end.x, end.y).scale.y = 1.7;
  const tip = glow(end.x, end.y, .05, .8, .6);
  group.add(tip);

  // Two strands on a flat sheet that always faces you: thin and straight at first, then wider, looser and fainter
  const air = { time: { value: seed * 40 }, body: { value: body } };
  const smoke = add(new THREE.PlaneGeometry(SMOKE.wide, SMOKE.high).translate(0, SMOKE.high / 2, 0), new THREE.ShaderMaterial({
    uniforms: air, transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `
      uniform float time, body; varying vec2 at;
      float strand(float shift, float wander) {
        float y = at.y, loose = y * y * (3. - 2. * y);
        float middle = .5 + wander * loose * (.15 * sin(y * 7. - time * .55 + shift) + .07 * sin(y * 15. - time * .9 + shift * 2.3))
                     + .012 * sin(y * 22. - time * 1.6 + shift) * min(1., y * 6.);
        float thick = mix(.012, .075, loose) * body;
        float off = (at.x - middle) / thick;
        return exp(-off * off) * mix(1., .4, loose);
      }
      void main() {
        // (at the very edge of the sheet at.y can be a hair over 1, and pow() of less than 0 is a bright line of nonsense)
        float rolling = .75 + .25 * sin(at.y * 11. - time * .8);
        float seen = (strand(0., 1.) + .6 * strand(2.1, -.8)) * rolling;
        seen *= smoothstep(0., .03, at.y) * pow(max(0., 1. - at.y), 1.3) * smoothstep(0., .1, at.x) * smoothstep(1., .9, at.x);
        gl_FragColor = vec4(.62, .48, .38, min(.75, seen * .7 * body));
        #include <colorspace_fragment>
      }` }), end.x, end.y + .04);
  scene.add(group);

  return { group, tip, smoke: smoke.material, drift(time, camera) {
    if (time !== null) air.time.value = time + seed * 40;
    smoke.rotation.y = Math.atan2(camera.position.x - group.position.x, camera.position.z - group.position.z);
  } };
}
