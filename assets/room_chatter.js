// What you hear in the room while no music is on, from recordings in the public domain:
// - people talking before a concert at La Fontaine, a jazz bar in Copenhagen (by Eightmate, freesound.org/s/573840)
// - when it rains outside the window, soft rain heard from indoors (by leonelmail, freesound.org/s/429081) and
//   distant thunder (by Soojay, freesound.org/s/319568)
// Spotify doesn't allow other sounds over its music, so this is silent while anything is on.
// loud: how much of the recording's own volume; from, to: the seconds of it to use; join: the overlap where it goes
// round; dull: the highest notes let through, as from across the room
export const SOUNDS = {
  chatter: { file: 'room_chatter.mp3', loud: .08, from: 5, to: 100, join: 3, dull: 3500 },  // past its quiet start, before a loud knock
  rain: { file: 'room_rain.mp3', loud: .7, from: 4, to: 44, join: 4, dull: 1500 },            // before the rain thins out; dull, or it sounds tinny
  thunder: { file: 'room_thunder.mp3', loud: .14, from: 14, to: 97, join: 4, dull: 3000 },  // before the loudest claps
};
const RAIN_FAR = .6;                        // the rain away from the window, 1 being at it
const FADE_IN = 4, FADE_OUT = .6, REST = 2;  // seconds; REST: the quiet after the music before the room comes back

// The part to use, with its end faded into its start so it can go round without a gap or a click
export function makeLoop(recording, part) {
  const rate = recording.sampleRate, from = Math.round(part.from * rate), join = Math.round(part.join * rate);
  const length = Math.round((Math.min(part.to, recording.duration) - part.from) * rate) - join;
  const loop = new AudioBuffer({ length, numberOfChannels: recording.numberOfChannels, sampleRate: rate });
  for (let channel = 0; channel < recording.numberOfChannels; channel++) {
    const all = recording.getChannelData(channel), once = all.slice(from, from + length);
    for (let i = 0; i < join; i++) {
      const turn = i / join * Math.PI / 2;
      once[i] = once[i] * Math.sin(turn) + all[from + length + i] * Math.cos(turn);
    }
    loop.copyToChannel(once, channel);
  }
  return loop;
}

// Plays a loop into `out`, a little dulled. Returns its level, at 0
export function play(loop, { dull }, out) {
  const { context } = out, source = new AudioBufferSourceNode(context, { buffer: loop, loop: true });
  const level = new GainNode(context, { gain: 0 });
  source.connect(new BiquadFilterNode(context, { type: 'lowpass', frequency: dull, Q: .5 })).connect(level).connect(out);
  source.start(0, Math.random() * loop.duration);
  return level;
}

async function load(name) {
  const sound = SOUNDS[name], response = await fetch(`/assets/${sound.file}${new URL(import.meta.url).search}`);
  if (!response.ok) throw new Error(`status ${response.status}`);
  return play(makeLoop(await context.decodeAudioData(await response.arrayBuffer()), sound), sound, volume);
}

// Everything goes through `volume`, so nothing in the room can be heard once that is at 0
let context = null, volume = null, loading = null, playing = false, silent = Promise.resolve();
let musicOn = false, change = 0;
const wanted = () => chatter.on && !musicOn && !document.hidden;

async function comeBack() {
  const mine = ++change;
  await silent;
  try {
    await (loading ??= load('chatter').then(level => { level.gain.value = SOUNDS.chatter.loud; }));
    if (raining > 0) letItRain();
  } catch (error) {  // the room is only quieter without it; tried again next time
    loading = null;
    console.warn(error);
    return;
  }
  if (mine !== change) return;
  playing = true;
  await context.resume();
  if (mine !== change) return;
  const { gain } = volume, now = context.currentTime;
  gain.cancelScheduledValues(now);
  gain.setValueAtTime(gain.value, now);
  gain.linearRampToValueAtTime(1, now + FADE_IN);
}

function goQuiet() {  // `silent` resolves once nothing can be heard
  change++;
  if (!playing) return;
  playing = false;
  const { gain } = volume, now = context.currentTime;
  gain.cancelScheduledValues(now);
  gain.setValueAtTime(gain.value, now);
  gain.linearRampToValueAtTime(0, now + FADE_OUT);
  silent = new Promise(resolve => setTimeout(resolve, FADE_OUT * 1000 + 60)).then(() => context.suspend()).catch(() => {});
}

// The rain comes and goes by itself, and is nearer at the window
const WEATHER = ['rain', 'thunder'], levels = {};  // their levels, once they are loaded
let raining = 0;  // how much is wanted, 0 to 1
function letItRain() {
  for (const name of WEATHER) {
    levels[name] ??= load(name).catch(error => { levels[name] = null; console.warn(error); });
    levels[name].then(level => level?.gain.setTargetAtTime(SOUNDS[name].loud * raining, context.currentTime, 1.2));
  }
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
    volume = new GainNode(context, { gain: 0 });
    volume.connect(context.destination);
    update();
  },
  // Whether it rains outside, and whether you are at the window
  rain(on, near) {
    const amount = on ? (near ? 1 : RAIN_FAR) : 0;
    if (amount === raining) return;
    raining = amount;
    if (playing || levels.rain) letItRain();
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
