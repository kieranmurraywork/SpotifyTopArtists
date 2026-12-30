// The murmur of a late-night bar, from a recording: people talking before a concert at La Fontaine, a jazz bar in
// Copenhagen (by Eightmate, freesound.org/s/573840, public domain). Spotify doesn't allow other sounds over its
// music, so this is silent while anything is on.
const LOUD = .08;                            // how much of the recording's own volume: very quiet
const PART = { from: 5, to: 100, join: 3 };  // seconds of it to use: past its quiet start, before a loud knock; join: the overlap
const FADE_IN = 4, FADE_OUT = .6, REST = 2;  // seconds; REST: the quiet after the music before the room comes back

// The part to use, with its end faded into its start so it can go round without a gap or a click
export function makeLoop(recording) {
  const rate = recording.sampleRate, from = Math.round(PART.from * rate), join = Math.round(PART.join * rate);
  const length = Math.round((Math.min(PART.to, recording.duration) - PART.from) * rate) - join;
  const loop = new AudioBuffer({ length, numberOfChannels: recording.numberOfChannels, sampleRate: rate });
  for (let channel = 0; channel < recording.numberOfChannels; channel++) {
    const all = recording.getChannelData(channel), part = all.slice(from, from + length);
    for (let i = 0; i < join; i++) {
      const turn = i / join * Math.PI / 2;
      part[i] = part[i] * Math.sin(turn) + all[from + length + i] * Math.cos(turn);
    }
    loop.copyToChannel(part, channel);
  }
  return loop;
}

// Plays the loop in an audio context, a little dulled, as from across the room. Returns its volume, at 0
export function buildSound(context, loop) {
  const source = new AudioBufferSourceNode(context, { buffer: loop, loop: true });
  const dull = new BiquadFilterNode(context, { type: 'lowpass', frequency: 3500, Q: .5 });
  const level = new GainNode(context, { gain: LOUD }), volume = new GainNode(context, { gain: 0 });
  source.connect(dull).connect(level).connect(volume).connect(context.destination);
  source.start(0, Math.random() * loop.duration);
  return volume;
}

async function load() {
  const response = await fetch(`/assets/room_chatter.mp3${new URL(import.meta.url).search}`);
  if (!response.ok) throw new Error(`status ${response.status}`);
  volume = buildSound(context, makeLoop(await context.decodeAudioData(await response.arrayBuffer())));
}

let context = null, volume = null, loading = null, playing = false, silent = Promise.resolve();
let musicOn = false, change = 0;
const wanted = () => chatter.on && !musicOn && !document.hidden;

async function comeBack() {
  const mine = ++change;
  await silent;
  try {
    await (loading ??= load());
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
