// The murmur of a late-night bar: voices too far off to make out, and now and then a glass. Made here rather than
// downloaded. Spotify doesn't allow other sounds over its music, so this is silent while anything is on.
const RATE = 16000;                       // enough for voices from across a room
const LOUD = .008;                        // how loud the murmur is, 1 being the most a speaker can do: very quiet
const FADE_IN = 4, FADE_OUT = .6, REST = 2;  // seconds; REST: the quiet after the music before the room comes back

const some = (low, high) => low + Math.random() * (high - low);
const VOWELS = [[730, 1090, 2440], [530, 1840, 2480], [390, 1990, 2550], [570, 840, 2410], [440, 1020, 2240],
                [300, 870, 2240], [500, 1500, 2500], [660, 1720, 2410]];  // where a mouth resonates for each

// One person talking nonsense: phrases of syllables with a falling tune, and pauses while somebody else talks.
// It starts and ends in a pause, so it can go round.
function talk(seconds) {
  const sound = new Float32Array(Math.round(seconds * RATE));
  const pitch = Math.random() < .5 ? some(90, 135) : some(165, 225), mouth = pitch > 150 ? 1.15 : 1, near = some(.4, 1);
  const hum = [500, 1500, 2500], was = [[0, 0], [0, 0], [0, 0]], WIDE = [90, 120, 180], STRONG = [1, .55, .2];
  let phase = 0;
  for (let time = some(.1, 2.5); ;) {
    const syllables = Math.round(some(3, 14)), lengths = Array.from({ length: syllables }, () => some(.11, .27));
    const whole = lengths.reduce((sum, each) => sum + each, 0), lift = some(.95, 1.15);
    if (time + whole > seconds - .1) break;
    lengths.forEach((length, i) => {
      const vowel = VOWELS[Math.floor(Math.random() * VOWELS.length)], strong = some(.45, 1) * near, hiss = Math.random() < .4 ? some(.05, .16) : 0;
      const from = Math.round(time * RATE), many = Math.round(length * RATE), tune = pitch * lift * (1.12 - .25 * i / syllables) * some(.94, 1.08);
      const turn = [[], [], []];
      for (let k = 0; k < many; k++) {
        const t = k / many;
        if (k % 32 === 0) for (let f = 0; f < 3; f++) {  // the mouth moves to the next vowel
          hum[f] += (vowel[f] * mouth - hum[f]) * .06;
          const r = Math.exp(-Math.PI * WIDE[f] / RATE);
          turn[f] = [2 * r * Math.cos(2 * Math.PI * hum[f] / RATE), -r * r, 1 - r];
        }
        phase = (phase + tune * (1 + .03 * Math.sin(t * Math.PI)) / RATE) % 1;
        const open = phase < .6 ? phase / .6 : 0;
        const breath = open * open * (1 - open) * 6.75 - .34 + (Math.random() - .5) * .08;
        let out = 0;
        for (let f = 0; f < 3; f++) {
          const now = turn[f][2] * breath + turn[f][0] * was[f][0] + turn[f][1] * was[f][1];
          was[f][1] = was[f][0]; was[f][0] = now;
          out += now * STRONG[f];
        }
        sound[from + k] = (out * Math.sin(Math.PI * t) ** .7 + (t < .25 ? (Math.random() - .5) * hiss * Math.sin(Math.PI * t * 4) : 0)) * strong;
      }
      time += length;
    });
    time += some(.4, 3.2);
  }
  return sound;
}

// Tables round the room: { seconds, side (-1 left to 1 right), voices }. Their lengths differ, so together they don't repeat
// for hours. Each voice starts at its own point of the round.
const TABLES = [{ seconds: 19, side: -.6, voices: 4 }, { seconds: 23, side: .15, voices: 4 }, { seconds: 29, side: .7, voices: 5 }];
export async function makeTables() {
  const tables = [];
  for (const { seconds, side, voices } of TABLES) {
    const sound = new Float32Array(seconds * RATE);
    for (let i = 0; i < voices; i++) {
      const voice = talk(seconds), shift = Math.floor(Math.random() * sound.length);
      for (let k = 0; k < sound.length; k++) sound[k] += voice[(k + shift) % sound.length];
      await new Promise(resolve => setTimeout(resolve));  // let the room draw a frame
    }
    const level = Math.sqrt(sound.reduce((sum, x) => sum + x * x, 0) / sound.length);
    for (let k = 0; k < sound.length; k++) sound[k] /= level;
    const buffer = new AudioBuffer({ length: sound.length, numberOfChannels: 1, sampleRate: RATE });
    buffer.copyToChannel(sound, 0);
    tables.push({ buffer, side });
  }
  return tables;
}

// Joins it up in an audio context: tables → duller, as through a room → echo → volume. Returns { volume, clink() }
export function buildSound(context, tables) {
  const volume = new GainNode(context, { gain: 0 }), dull = new BiquadFilterNode(context, { type: 'lowpass', frequency: 1500, Q: .4 });
  const thin = new BiquadFilterNode(context, { type: 'highpass', frequency: 200, Q: .5 });
  const long = Math.round(context.sampleRate * 1.1), echo = new AudioBuffer({ length: long, numberOfChannels: 2, sampleRate: context.sampleRate });
  for (const channel of [0, 1]) {
    const tail = echo.getChannelData(channel);
    let power = 0;
    for (let i = 0; i < long; i++) { tail[i] = (Math.random() * 2 - 1) * Math.exp(-i / context.sampleRate * 5.5); power += tail[i] ** 2; }
    for (let i = 0; i < long; i++) tail[i] /= Math.sqrt(power);  // as loud after it as before
  }
  const room = new ConvolverNode(context, { buffer: echo, disableNormalization: true }), straight = new GainNode(context, { gain: .35 });
  const murmur = new GainNode(context, { gain: LOUD });
  dull.connect(thin).connect(murmur);
  murmur.connect(room).connect(volume);
  murmur.connect(straight).connect(volume);
  volume.connect(context.destination);
  for (const { buffer, side } of tables) {
    const source = new AudioBufferSourceNode(context, { buffer, loop: true });
    source.connect(new StereoPannerNode(context, { pan: side })).connect(dull);
    source.start(0, Math.random() * buffer.duration);
  }
  return { volume, clink(at = context.currentTime) {  // two glasses, or one put down
    const note = some(1900, 3100), side = new StereoPannerNode(context, { pan: some(-.8, .8) }), far = some(.25, 1);
    side.connect(room);
    for (let hits = Math.random() < .4 ? 2 : 1; hits > 0; hits--, at += some(.07, .16)) {
      [[1, 1, .3], [2.32, .5, .16], [3.9, .22, .08]].forEach(([times, strong, seconds]) => {
        const ring = new OscillatorNode(context, { frequency: note * times * some(.995, 1.005) }), dying = new GainNode(context, { gain: 0 });
        dying.gain.setValueAtTime(0, at);
        dying.gain.linearRampToValueAtTime(LOUD * .8 * strong * far, at + .002);
        dying.gain.exponentialRampToValueAtTime(1e-6, at + seconds * 2.2);
        ring.connect(dying).connect(side);
        ring.start(at); ring.stop(at + seconds * 2.3);
      });
    }
  } };
}

let context = null, sound = null, making = null, playing = false, silent = Promise.resolve();
let musicOn = false, change = 0, nextClink = 0;
const wanted = () => chatter.on && !musicOn && !document.hidden;

async function comeBack() {
  const mine = ++change;
  await silent;
  await (making ??= makeTables().then(tables => { sound = buildSound(context, tables); }));
  if (mine !== change) return;
  playing = true;
  await context.resume();
  if (mine !== change) return;
  const { gain } = sound.volume, now = context.currentTime;
  gain.cancelScheduledValues(now);
  gain.setValueAtTime(gain.value, now);
  gain.linearRampToValueAtTime(1, now + FADE_IN);
  const later = () => { nextClink = setTimeout(() => { sound.clink(); later(); }, some(5000, 19000)); };
  later();
}

function goQuiet() {  // `silent` resolves once nothing can be heard
  change++;
  clearTimeout(nextClink);
  if (!playing) return;
  playing = false;
  const { gain } = sound.volume, now = context.currentTime;
  gain.cancelScheduledValues(now);
  gain.setValueAtTime(gain.value, now);
  gain.linearRampToValueAtTime(0, now + FADE_OUT);
  silent = new Promise(resolve => setTimeout(resolve, FADE_OUT * 1000 + 60)).then(() => context.suspend()).catch(() => {});
}

let waiting = 0;
function update(rest = 0) {
  clearTimeout(waiting);
  if (!wanted()) goQuiet();
  else if (!playing && context) waiting = setTimeout(comeBack, rest * 1000);
}
document.addEventListener('visibilitychange', () => update());

export const chatter = {
  get on() { try { return localStorage.getItem('room-sound') !== 'off'; } catch { return true; } },
  set on(choice) {
    try { localStorage.setItem('room-sound', choice ? 'on' : 'off'); } catch { /* not remembered */ }
    chatter.wake();
    update();
  },
  // Call from a click or key press: browsers allow no sound before one
  wake() {
    if (context || !chatter.on) return;
    context = new AudioContext();
    context.suspend().catch(() => {});
    update();
  },
  // Whether music is on, even paused
  music(on) {
    if (on === musicOn) return;
    musicOn = on;
    update(REST);
  },
  // Resolves when the room is silent, so music can start
  hush() { chatter.music(true); return silent; },
};
