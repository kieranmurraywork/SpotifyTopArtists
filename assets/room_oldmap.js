// An old engraved map of the world on parchment, drawn here: [longitude, latitude] round each coast, roughly
const LANDS = [
  ['#c9a46a', [[-168, 66], [-156, 71], [-141, 70], [-125, 70], [-115, 68], [-95, 72], [-82, 67], [-94, 59], [-88, 56], [-82, 55], [-79, 52], [-77, 60], [-70, 61], [-65, 59], [-56, 52], [-66, 50], [-65, 45], [-70, 42], [-76, 35], [-81, 31], [-80, 25], [-84, 30], [-90, 29], [-97, 26], [-97, 20], [-91, 18], [-87, 21], [-88, 16], [-83, 15], [-83, 10], [-79, 9], [-85, 11], [-95, 16], [-105, 20], [-113, 31], [-115, 28], [-110, 23], [-118, 34], [-124, 42], [-124, 48], [-135, 58], [-152, 60], [-164, 55], [-158, 58], [-166, 62]]],
  ['#d0a878', [[-79, 9], [-72, 12], [-60, 9], [-50, 1], [-35, -6], [-39, -15], [-41, -22], [-48, -26], [-57, -36], [-62, -39], [-65, -42], [-67, -50], [-71, -54], [-75, -48], [-73, -38], [-71, -30], [-70, -18], [-76, -14], [-81, -5], [-78, 2]]],
  ['#c8ab72', [[-17, 15], [-16, 24], [-9, 32], [-5, 36], [10, 37], [11, 33], [20, 31], [32, 31], [35, 25], [38, 19], [43, 11], [51, 12], [47, 4], [41, -3], [40, -15], [35, -20], [33, -27], [25, -34], [18, -34], [12, -17], [13, -6], [9, 4], [-8, 4], [-14, 10]]],
  ['#cdb183', [[-9, 37], [-9, 43], [-1, 44], [-4, 48], [4, 52], [9, 54], [8, 57], [12, 55], [21, 55], [24, 59], [30, 60], [22, 61], [25, 65], [17, 61], [16, 56], [11, 59], [5, 60], [14, 68], [27, 71], [42, 67], [40, 64], [55, 69], [70, 73], [85, 74], [104, 78], [120, 73], [140, 73], [160, 70], [180, 69], [178, 63], [163, 60], [157, 51], [155, 59], [142, 59], [137, 54], [140, 47], [129, 42], [127, 35], [121, 40], [118, 38], [122, 31], [117, 23], [108, 21], [109, 12], [103, 10], [100, 13], [104, 1], [98, 9], [94, 17], [88, 22], [80, 14], [77, 8], [72, 20], [66, 25], [57, 26], [51, 29], [51, 25], [56, 24], [59, 22], [52, 16], [44, 12], [39, 21], [35, 28], [36, 36], [27, 37], [29, 41], [41, 42], [33, 46], [28, 43], [23, 40], [22, 37], [19, 42], [13, 45], [18, 40], [15, 38], [9, 44], [3, 42], [0, 39], [-5, 36]]],
  ['#d3b487', [[114, -22], [122, -18], [130, -12], [136, -12], [140, -17], [143, -11], [146, -19], [153, -27], [150, -37], [140, -38], [131, -31], [116, -35]]],
  ['#d8c49a', [[-46, 60], [-54, 70], [-68, 77], [-35, 83], [-18, 78], [-23, 70], [-40, 65]]], ['#c99f78', [[-5, 50], [1, 51], [-1, 54], [-3, 58], [-6, 57], [-3, 54]]], ['#c0ad74', [[-10, 52], [-6, 52], [-6, 55], [-10, 54]]],
  ['#d8c49a', [[-24, 65], [-14, 64], [-15, 66], [-23, 66]]], ['#c8a472', [[44, -16], [50, -15], [47, -25], [44, -23]]], ['#c99f78', [[130, 32], [137, 34], [141, 37], [142, 44], [139, 38], [132, 35]]],
  ['#c0ad74', [[95, 5], [105, -5], [103, -1]]], ['#cdb183', [[109, 1], [117, 6], [116, -4], [110, -3]]], ['#c8a472', [[132, -1], [147, -6], [150, -10], [138, -8]]], ['#c0ad74', [[173, -35], [178, -38], [170, -46], [167, -45], [173, -41]]],
  ['#c99f78', [[-84, 22], [-75, 20], [-80, 23]]], ['#c0ad74', [[-74, 19], [-69, 19], [-72, 18]]], ['#c0ad74', [[106, -6], [114, -7], [110, -8]]], ['#c8a472', [[120, 18], [124, 12], [126, 7], [121, 13]]], ['#c0ad74', [[119, 0], [124, 1], [122, -5]]],
  ['#c99f78', [[80, 9], [82, 7], [80, 6]]], ['#c8a472', [[145, -41], [148, -41], [147, -43]]], ['#d8c49a', [[12, 79], [27, 80], [17, 77]]], ['#c0ad74', [[9, 41], [10, 39], [8, 39]]], ['#c0ad74', [[24, 35], [26, 35], [25, 35.4]]],
  ['#d8c49a', [[-90, 74], [-80, 73], [-68, 68], [-65, 63], [-74, 65], [-86, 71]]], ['#d8c49a', [[-120, 73], [-105, 73], [-102, 69], [-116, 70]]],
  ['#d9c69c', [[-180, -72], [-140, -74], [-100, -72], [-62, -64], [-58, -72], [-20, -71], [30, -68], [80, -67], [130, -66], [165, -71], [180, -72], [180, -90], [-180, -90]]],
];
const LAKES = [[[48, 46], [53, 46], [52, 41], [54, 37], [50, 37], [49, 42]], [[-92, 47], [-85, 48], [-84, 46.5], [-90, 46.6]], [[-87.5, 45], [-85, 45.5], [-86.5, 42]], [[-83, 45.5], [-80, 45], [-82, 43]], [[32, 0], [34, 0], [33, -2.5]], [[29, -4], [30, -5], [31, -8.5]], [[103, 51.5], [109, 55], [108, 53]]];
const RIVERS = [[[31, 31], [32, 24], [33, 18], [32, 8], [33, 0]], [[-50, 0], [-58, -3], [-68, -4], [-76, -5]], [[-90, 29], [-91, 35], [-90, 41], [-95, 47]], [[45, 46], [46, 51], [49, 55], [38, 57]], [[29, 45], [20, 45], [16, 48], [9, 48]], [[12, -6], [18, 1], [25, 0], [27, -9]],
  [[121, 31], [112, 30], [104, 29], [97, 34]], [[88, 22], [84, 25], [78, 29]], [[67, 24], [71, 30], [76, 34]], [[6, 5], [5, 13], [-4, 17], [-9, 11]], [[73, 68], [66, 60], [74, 55], [84, 50]], [[82, 71], [88, 62], [93, 52]], [[126, 72], [125, 63], [108, 55]], [[-58, -34], [-58, -26], [-50, -19]], [[48, 30], [44, 34], [40, 38]]];
// Ranges of hills, from one end to the other
const RANGES = [[[-122, 49], [-106, 36], 11], [[-105, 34], [-99, 19], 6], [[-83, 35], [-74, 43], 6], [[-78, 2], [-76, -10], 6], [[-70, -16], [-71, -44], 12], [[-6, 32], [8, 35], 6], [[7, 45.5], [15, 47], 5], [[58, 52], [60, 66], 6], [[74, 35], [96, 29], 11], [[72, 41], [92, 44], 8], [[95, 52], [118, 56], 8],
  [[43, 43], [48, 41], 3], [[36, 6], [40, 12], 4], [[28, -30], [31, -24], 3], [[147, -36], [148, -22], 6], [[45, 34], [56, 28], 5], [[9, 61], [16, 67], 5], [[75, 10], [74, 19], 4], [[134, 62], [150, 66], 6], [[100, 20], [103, 27], 3]];
const NAMES = [  // [words, longitude, latitude, size, letter gap, tilt]
  ['AFRICA', 21, 6, 60, 16], ['EUROPA', 29, 48.6, 27, 5], ['ASIA', 95, 42, 70, 24], ['AMERICA', -100, 43, 44, 6], ['SEPTENTRIONALIS', -101, 38, 19, 3], ['AMERICA', -58, -4, 38, 5], ['MERIDIONALIS', -58, -8.5, 18, 2], ['TERRA AUSTRALIS INCOGNITA', 20, -77, 25, 7],
  ['OCEANUS ATLANTICUS', -40, 30, 34, 8, -.12], ['MARE AETHIOPICUM', -13, -18, 32, 7, .1], ['MARE INDICUM', 76, -22, 40, 10], ['OCEANUS PACIFICUS', -140, 6, 46, 14], ['MARE AUSTRALE', -120, -42, 38, 12], ['MARE GLACIALE', 42, 76, 15, 3], ['MARE INTERNUM', 18, 34.6, 14, 2], ['SINUS BENGALAE', 88, 14, 14, 1], ['MARE SINENSE', 114, 15, 14, 1],
  ['Hispania', -4, 40, 19], ['Gallia', 2, 47, 18], ['Germania', 11, 51, 17], ['Italia', 13, 43, 13, 0, .7], ['Britannia', -1.5, 52.6, 12], ['Hibernia', -8, 53.4, 11], ['Scandia', 15, 62, 17], ['Russia', 42, 57.5, 26, 4], ['Graecia', 22, 40, 11], ['Anatolia', 33, 39, 16], ['Islandia', -19, 65, 12],
  ['Aegyptus', 28, 27, 20], ['Sahara', 5, 23, 30, 6], ['Guinea', -4, 8, 18], ['Abissinia', 39, 9, 17], ['Congo', 20, -4, 20], ['Marocco', -6, 31, 13], ['Libya', 17, 27, 17], ['Zanguebar', 36, -7, 14], ['C. Bonae Spei', 22, -32, 14], ['Madagascar', 52.5, -20, 11, 0, 1.3],
  ['Arabia', 45, 23, 24, 3], ['Persia', 55, 33, 22, 3], ['India', 78, 22, 26, 4], ['China', 108, 32, 32, 8], ['Tartaria', 80, 53, 26, 8], ['Siberia', 102, 63, 32, 10], ['Tibet', 86, 32, 15], ['Siam', 101, 16, 14], ['Iaponia', 137, 37.5, 13, 0, -.7], ['Sumatra', 101, 0, 11, 0, .8], ['Borneo', 113, 1, 13], ['Nova Guinea', 141, -5, 13], ['Hollandia Nova', 133, -25, 27, 4], ['Nova Zeelandia', 172, -42, 12, 0, -.9],
  ['Canada', -76, 52, 24, 4], ['Nova Francia', -73, 48, 15], ['Virginia', -80, 38, 14], ['Florida', -83, 31, 13], ['Louisiana', -93, 34, 17], ['Mexico', -102, 24, 20], ['California', -117, 38, 14, 0, .8], ['Groenlandia', -40, 73, 14], ['Alaska', -152, 64, 18], ['Cuba', -79, 21.6, 10],
  ['Peruvia', -74, -10, 16], ['Brasilia', -48, -14.5, 24, 3], ['Chili', -70.5, -34, 13, 0, 1.4], ['Patagonia', -69, -45, 15], ['Guiana', -59, 4, 15], ['Paraguay', -58, -23, 14],
];

export function drawOldMap(c, w, h) {
  const at = ([lon, lat]) => [(lon + 180) / 360 * w, (90 - lat) / 180 * h], INK = '#4b2c14';
  let seed = 7;
  const chance = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };  // the same map every time
  const placed = (lon, lat, tilt, draw) => {  // wider towards the poles, as the ball will squeeze it
    c.save(); c.translate(...at([lon, lat])); c.scale(Math.min(4, 1 / Math.cos(lat * Math.PI / 180)), 1); c.rotate(tilt); draw(); c.restore();
  };
  const line = (points, close = false) => { c.beginPath(); points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); if (close) c.closePath(); };
  // bays and headlands: each stretch of coast broken in the middle again and again
  const rough = (points, close, strength, times) => {
    for (let round = 0; round < times; round++) {
      points = points.flatMap((from, i) => {
        const to = points[i + 1] ?? (close ? points[0] : null);
        if (!to) return [from];
        const dx = to[0] - from[0], dy = to[1] - from[1], push = (chance() - .5) * strength;
        return [from, [(from[0] + to[0]) / 2 - dy * push, (from[1] + to[1]) / 2 + dx * push]];
      });
    }
    return points;
  };

  // ---------- parchment ----------
  c.fillStyle = '#c8ae78'; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 420; i++) {
    const x = chance() * w, y = chance() * h, size = 40 + chance() * 330, g = c.createRadialGradient(x, y, 0, x, y, size);
    g.addColorStop(0, chance() < .55 ? 'rgba(128,84,34,.10)' : 'rgba(250,234,190,.12)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(x - size, y - size, size * 2, size * 2);
  }
  c.fillStyle = 'rgba(95,58,22,.16)';
  for (let i = 0; i < 5200; i++) c.fillRect(chance() * w, chance() * h, 1 + chance() * 2, 1 + chance() * 2);

  // ---------- sailing lines out of the compass roses, and the grid ----------
  const ROSES = [[-32, 12, 76], [70, -34, 70], [-128, -18, 84], [-160, 34, 58], [165, 18, 56], [-10, -42, 60]];
  c.lineWidth = 1.3;
  for (const [lon, lat] of ROSES) for (let i = 0; i < 32; i++) {
    const [x, y] = at([lon, lat]), turn = i * Math.PI / 16;
    c.strokeStyle = i % 4 ? 'rgba(75,44,20,.16)' : 'rgba(140,48,28,.24)';
    line([[x, y], [x + Math.cos(turn) * w * .17, y + Math.sin(turn) * w * .17]]); c.stroke();
  }
  c.strokeStyle = 'rgba(75,44,20,.34)'; c.lineWidth = 1.6;
  for (let lon = -180; lon < 180; lon += 10) { line([at([lon, 80]), at([lon, -80])]); c.stroke(); }
  for (let lat = -80; lat <= 80; lat += 10) { line([at([-180, lat]), at([180, lat])]); c.stroke(); }

  // ---------- land ----------
  const coasts = LANDS.map(([tint, coast]) => [tint, rough(coast.map(at), true, .42, coast.length > 8 ? 4 : 3)]);
  c.lineJoin = c.lineCap = 'round';
  for (const [wide, strength] of [[46, .07], [36, .09], [27, .12], [18, .16], [10, .22]]) {  // engraved water lines along every shore
    for (const [, coast] of coasts) {
      line(coast, true); c.strokeStyle = `rgba(75,44,20,${strength})`; c.lineWidth = wide; c.stroke();
      c.strokeStyle = 'rgba(200,174,120,.75)'; c.lineWidth = wide - 3; c.stroke();
    }
  }
  for (const [tint, coast] of coasts) {
    c.save(); line(coast, true); c.fillStyle = '#efdfb6'; c.fill(); c.clip();
    c.strokeStyle = tint; c.globalAlpha = .95; c.lineWidth = 60; c.filter = 'blur(9px)'; c.stroke(); c.filter = 'none';  // a wash of colour inside the border
    c.globalAlpha = 1; c.restore();
    line(coast, true); c.strokeStyle = INK; c.lineWidth = 3.2; c.stroke();
  }
  for (const lake of LAKES) { line(rough(lake.map(at), true, .4, 3), true); c.fillStyle = '#c8ae78'; c.fill(); c.strokeStyle = INK; c.lineWidth = 2; c.stroke(); }
  for (const river of RIVERS) { line(rough(river.map(at), false, .5, 4)); c.strokeStyle = 'rgba(75,44,20,.75)'; c.lineWidth = 2; c.stroke(); }
  for (const [from, to, many] of RANGES) for (let i = 0; i < many * 2; i++) {  // little hills, shaded on one side
    const t = (i + .5) / (many * 2), size = 9 + chance() * 8;
    placed(from[0] + (to[0] - from[0]) * t + (chance() - .5) * 2.4, from[1] + (to[1] - from[1]) * t + (chance() - .5) * 2.4, 0, () => {
      c.beginPath(); c.moveTo(-size, size * .6); c.quadraticCurveTo(-size * .3, -size * .9, 0, -size); c.quadraticCurveTo(size * .3, -size * .5, size, size * .6);
      c.fillStyle = '#dcc596'; c.fill(); c.strokeStyle = INK; c.lineWidth = 1.7; c.stroke();
      c.lineWidth = 1.1;
      for (let k = 1; k < 4; k++) { line([[size * k * .2, -size * (.95 - k * .22)], [size * k * .16, size * .5]]); c.stroke(); }
    });
  }
  for (let i = 0; i < 260; i++) {  // woods and towns
    const [lon, lat] = [[20, 52], [100, 60], [-75, 47], [-60, -6], [20, 0], [105, 27], [45, 58], [-88, 38]][i % 8];
    placed(lon + (chance() - .5) * 26, lat + (chance() - .5) * 11, 0, () => {
      c.strokeStyle = 'rgba(75,44,20,.7)'; c.lineWidth = 1.3;
      c.beginPath(); c.arc(0, 0, 3.4, 0, 7); c.moveTo(0, 3.4); c.lineTo(0, 7.5); c.stroke();
    });
  }

  // ---------- the great circles, ruled like a scale ----------
  for (const [lat, colour] of [[0, '#8c301c'], [23.5, '#7a4a22'], [-23.5, '#7a4a22'], [66.5, '#7a4a22'], [-66.5, '#7a4a22']]) {
    const y = at([0, lat])[1], half = lat ? 2.5 : 6;
    c.strokeStyle = colour; c.lineWidth = 1.8;
    if (lat) c.setLineDash([16, 9]);
    for (const side of [-half, half]) { line([[0, y + side], [w, y + side]]); c.stroke(); }
    c.setLineDash([]);
    if (!lat) for (let lon = 0; lon < 360; lon += 5) if (lon / 5 % 2) { c.fillStyle = colour; c.fillRect(lon / 360 * w, y - half, w / 72, half * 2); }
  }

  // ---------- roses, ships and monsters ----------
  for (const [lon, lat, size] of ROSES) placed(lon, lat, 0, () => {
    c.fillStyle = '#dcc798'; c.strokeStyle = INK; c.lineWidth = 2;
    c.beginPath(); c.arc(0, 0, size * .62, 0, 7); c.fill(); c.stroke();
    c.beginPath(); c.arc(0, 0, size * .54, 0, 7); c.stroke();
    for (const [many, long, wide, dark] of [[16, .52, .07, '#a98550'], [8, .74, .13, '#8c301c'], [4, 1, .17, INK]]) for (let i = 0; i < many; i++) {
      c.save(); c.rotate(i * 2 * Math.PI / many + (many === 4 ? 0 : Math.PI / many));
      for (const side of [-1, 1]) { line([[0, 0], [side * size * wide, -size * wide], [0, -size * long]], true); c.fillStyle = side > 0 ? dark : '#ead9ae'; c.fill(); c.lineWidth = 1.2; c.stroke(); }
      c.restore();
    }
    c.fillStyle = INK; c.font = `700 ${size * .3}px Georgia, serif`; c.textAlign = 'center'; c.fillText('N', 0, -size * 1.06);
  });
  for (const [lon, lat, size, way] of [[-48, 40, 30, 1], [-22, -6, 26, -1], [62, -8, 28, 1], [-155, -30, 32, 1], [-112, 12, 26, -1], [150, 30, 24, -1], [92, -42, 28, 1]]) placed(lon, lat, 0, () => {
    c.scale(way * size / 30, size / 30); c.strokeStyle = INK; c.lineWidth = 1.8;
    c.beginPath(); c.moveTo(-30, 6); c.quadraticCurveTo(0, 18, 30, 2); c.lineTo(22, 20); c.quadraticCurveTo(0, 27, -22, 20); c.closePath(); c.fillStyle = '#a77f49'; c.fill(); c.stroke();
    for (const [x, tall] of [[-15, 26], [2, 38], [17, 25]]) {
      line([[x, 10], [x, -tall]]); c.stroke();
      for (const part of [.28, .66]) {
        const y = -tall * part, broad = 9 - part * 4;
        c.beginPath(); c.moveTo(x - broad, y - 8); c.quadraticCurveTo(x + broad + 7, y, x - broad, y + 8); c.quadraticCurveTo(x - broad + 5, y, x - broad, y - 8); c.fillStyle = '#efe0ba'; c.fill(); c.stroke();
      }
      line([[x, -tall], [x + 9, -tall + 3], [x, -tall + 6]], true); c.fillStyle = '#8c301c'; c.fill();
    }
    c.lineWidth = 1.2;
    for (const y of [27, 32]) { c.beginPath(); for (let x = -34; x < 34; x += 17) { c.moveTo(x, y); c.quadraticCurveTo(x + 8, y - 6, x + 16, y); } c.stroke(); }
  });
  for (const [lon, lat, size, way] of [[-28, 48, 28, 1], [-22, -30, 30, -1], [104, -22, 28, 1], [-98, -10, 32, -1], [175, -14, 28, 1]]) placed(lon, lat, 0, () => {  // a sea serpent
    c.scale(way * size / 30, size / 30); c.strokeStyle = INK;
    for (const [colour, wide] of [[INK, 11], ['#b98f55', 7.5]]) {
      c.strokeStyle = colour; c.lineWidth = wide;
      for (const [x, broad] of [[-26, 9], [-2, 11], [22, 8]]) { c.beginPath(); c.arc(x, 8, broad, Math.PI, 0); c.stroke(); }
      c.beginPath(); c.moveTo(38, 8); c.quadraticCurveTo(36, -14, 44, -20); c.quadraticCurveTo(50, -24, 56, -17); c.stroke();
    }
    c.fillStyle = INK; c.beginPath(); c.arc(50, -20, 1.8, 0, 7); c.fill();
    c.strokeStyle = INK; c.lineWidth = 1.2;
    c.beginPath(); for (let x = -46; x < 50; x += 16) { c.moveTo(x, 12); c.quadraticCurveTo(x + 8, 6, x + 15, 12); } c.stroke();
  });

  // ---------- names ----------
  c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const [words, lon, lat, size, gap = 0, tilt = 0] of NAMES) placed(lon, lat, tilt, () => {
    const capitals = words === words.toUpperCase();
    c.font = `${capitals ? '700' : 'italic 600'} ${size}px "Hoefler Text", Baskerville, Georgia, serif`;
    c.letterSpacing = `${gap}px`;
    c.strokeStyle = 'rgba(232,214,170,.7)'; c.lineWidth = size * .22; c.strokeText(words, 0, 0);
    c.fillStyle = INK; c.fillText(words, 0, 0);
  });
  c.letterSpacing = '0px';
  const g = c.createLinearGradient(0, 0, 0, h);  // browner towards the poles and the join, where hands have been
  g.addColorStop(0, 'rgba(90,52,18,.35)'); g.addColorStop(.2, 'rgba(90,52,18,0)'); g.addColorStop(.47, 'rgba(90,52,18,0)'); g.addColorStop(.5, 'rgba(90,52,18,.3)');
  g.addColorStop(.53, 'rgba(90,52,18,0)'); g.addColorStop(.8, 'rgba(90,52,18,0)'); g.addColorStop(1, 'rgba(90,52,18,.35)');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
}
