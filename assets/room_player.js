// The room's Spotify connection, and the player behind the turntable (Spotify's Web Playback SDK).
const $ = id => document.getElementById(id);

export function notice(text) {
  $('notice').textContent = text;
  $('notice').hidden = !text;
}

const RETURNED = {  // what /room/callback says after Spotify's approval page
  connected: 'Spotify is connected.',
  cancelled: 'Spotify was not connected. You can try again whenever you like.',
  expired: 'That approval page was too old. Press Connect Spotify again.',
  failed: "Spotify didn't finish connecting. Press Connect Spotify to try again.",
  port: 'Spotify can only be connected at localhost:8080.',
};
const CONNECT_HELP = "First time? Add http://127.0.0.1:8080/room/callback to your app's Redirect URIs at developer.spotify.com.";

// A token that is valid now, or null (and the page says why).
let status = 'disconnected';
export async function token() {
  let answer;
  try {
    const response = await fetch('/room/token');
    answer = response.status === 403 ? { status: 'elsewhere' } : response.ok ? await response.json() : { status: 'offline' };
  } catch { answer = { status: 'offline' }; }
  status = answer.status;
  $('connect').hidden = answer.status !== 'disconnected';
  $('connect').title = CONNECT_HELP;
  if (answer.status === 'offline') notice("Couldn't reach Spotify, so records are silent for now.");
  return answer.token ?? null;
}

export async function connect() {
  const address = new URL(location.href), returned = address.searchParams.get('spotify');
  if (returned) {  // don't repeat the message on a reload
    address.searchParams.delete('spotify');
    history.replaceState(null, '', address);
  }
  const connected = Boolean(await token());
  if (RETURNED[returned] && (returned !== 'connected' || connected)) notice(RETURNED[returned]);
  else if (!connected && !$('connect').hidden) notice(CONNECT_HELP);
  if (connected) openPlayer();
  return connected;
}

// ---------- Spotify's player, in this tab ----------
let sdk = null, device = null, deviceReady;      // deviceReady: a promise, once the player is being opened
let song = null;                                 // { index, position, duration, at, last } from Spotify's last message
let album = null;                                // { uri, tracks, heard }: what the turntable or the jukebox (list: true) asked for
let pausing = null;                              // the last stop, which has to be over before the next start
let turn = 0;                                    // goes up with every start and stop, so late answers are ignored
let elsewhere = false;                           // playback was moved to another device

const WHY_SILENT = {
  disconnected: 'Connect Spotify to hear anything.',
  elsewhere: 'Records only make a sound on the computer running the app.',
  unavailable: 'No Spotify app is set up, so records are silent.',
  offline: "Couldn't reach Spotify, so records are silent for now.",
};

function openPlayer() {
  deviceReady ??= new Promise(resolve => {
    const fail = text => { notice(text); resolve(null); };
    window.onSpotifyWebPlaybackSDKReady = () => {
      sdk = new window.Spotify.Player({
        name: 'Record room', volume: .4,
        getOAuthToken: async give => { const valid = await token(); if (valid) give(valid); },
      });
      sdk.addListener('ready', ({ device_id }) => { device = device_id; resolve(device_id); });
      sdk.addListener('not_ready', () => { device = null; stopped('Spotify lost its connection. Press Play to carry on.'); });
      sdk.addListener('player_state_changed', heard);
      sdk.addListener('initialization_error', () => fail("This browser can't play Spotify. Try Chrome, Safari or Firefox."));
      sdk.addListener('account_error', () => fail('Playing records needs Spotify Premium.'));
      sdk.addListener('authentication_error', () => {
        $('connect').hidden = false;
        fail('Spotify refused the login. Press Connect Spotify to log in again.');
      });
      sdk.addListener('playback_error', () => stopped("Spotify couldn't play that. Press Play to try again."));
      sdk.addListener('autoplay_failed', () => stopped('Your browser blocked the sound. Press Play.'));
      sdk.connect().then(connected => { if (!connected) fail("Spotify's player didn't start. Reload the page to try again."); });
    };
    if (window.Spotify) { window.onSpotifyWebPlaybackSDKReady(); return; }
    const script = document.createElement('script');
    script.src = 'https://sdk.scdn.co/spotify-player.js';
    script.onerror = () => { deviceReady = undefined; fail(WHY_SILENT.offline); };
    document.head.append(script);
  });
  return deviceReady;
}
addEventListener('pagehide', () => sdk?.disconnect());

function stopped(text) {
  player.playing = false;
  notice(text);
  player.changed();
}

// Spotify's web address for the player; throws with a message fit for the page
async function ask(path, body) {
  const valid = await token();
  if (!valid) throw new Error(WHY_SILENT[status]);
  let response;
  try {
    response = await fetch(`https://api.spotify.com/v1/me/player${path}`, {
      method: 'PUT', headers: { Authorization: `Bearer ${valid}`, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body) });
  } catch { throw new Error("Couldn't reach Spotify. Press Play to try again."); }
  if (response.ok) return;
  throw new Error({ 401: 'Spotify refused the login. Reload the page to try again.',
                    403: "Spotify wouldn't play this. It needs Premium, and the music has to be available where you are.",
                    404: "Spotify couldn't find this, or the player. Press Play to try again.",
                    429: 'Spotify is asking for a short break. Try again in a minute.' }[response.status]
                  ?? "Spotify had a problem playing this. Press Play to try again.");
}

// Every change Spotify reports: song, pause, position, or null once playback moved to another device
function heard(state) {
  if (!album) return;
  if (!state) {
    if (!album.heard) return;
    elsewhere = true;
    stopped('The music moved to another device. Press Play to bring it back.');
    return;
  }
  const now = state.track_window.current_track;
  if (!now) return;
  let index = album.tracks.findIndex(track => track.uri === now.uri || track.uri === now.linked_from?.uri || track.name === now.name);
  // Spotify may play a single under another of its ids and names: take what starts after we asked
  if (album.single && index < 0 && !album.heard && album.asked && performance.now() - album.asked > 700 && !state.paused) {
    album.tracks[0].uri = now.uri;
    index = 0;
  }
  // (a playlist's tracks aren't looked up, so for those the index stays -1)
  const same = album.single ? index === 0 : !state.context?.uri || state.context.uri === album.uri;
  if (!album.heard && !same) return;  // still the music from before this record
  const wasLast = song?.last;
  if (album.heard && (!same || (album.tracks.length && index < 0))) {  // Spotify went on to something else
    if (wasLast) { sdk.pause(); finish(); } else { album = null; finish(); notice('Spotify is playing something else now.'); }
    return;
  }
  if (state.paused && state.position === 0 && wasLast && player.playing) { finish(); return; }
  if (!state.paused && (!album.heard || !player.playing)) notice('');  // sound again: whatever we said is over
  if (!state.paused) album.heard = true;
  elsewhere = false;
  song = { index, position: state.position, duration: state.duration, at: performance.now(),
           first: album.list ? state.track_window.previous_tracks?.length === 0 : index === 0,
           last: album.tracks.length ? index === album.tracks.length - 1 : !state.track_window.next_tracks.length };
  player.playing = album.heard ? !state.paused : player.playing;
  player.song = now.name;
  player.artist = (now.artists ?? []).map(artist => artist.name).join(', ');
  player.cover = [...now.album?.images ?? []].sort((a, b) => (a.width ?? 0) - (b.width ?? 0))[0]?.url ?? '';  // the smallest: only its colour is used
  player.changed();
}

function finish() {  // the needle reached the middle
  Object.assign(player, { playing: false, ended: true, song: '', artist: '', cover: '' });
  song = null;
  player.changed();
}

// ---------- the needle ----------
// A thump and a crackle as the needle lands, made here rather than downloaded. Spotify doesn't allow other sounds
// over its music, so a record only starts once this has finished.
const NEEDLE_SECONDS = 1.5;
let speaker = null, crackle = null, landing = null;  // landing: the sound that is playing now
const needleSound = {
  get on() { try { return localStorage.getItem('needle-sound') !== 'off'; } catch { return true; } },
  set on(wanted) { try { localStorage.setItem('needle-sound', wanted ? 'on' : 'off'); } catch { /* not remembered */ } },
};

function makeCrackle() {
  const rate = speaker.sampleRate, length = Math.round(rate * NEEDLE_SECONDS);
  const buffer = speaker.createBuffer(1, length, rate), sound = buffer.getChannelData(0);
  let hiss = 0;
  for (let i = 0; i < length; i++) {
    const t = i / rate;
    hiss = hiss * .82 + (Math.random() * 2 - 1) * .18;
    sound[i] = hiss * .035 * Math.min(1, t * 6)
      + Math.sin(2 * Math.PI * (52 + 40 * Math.exp(-t * 30)) * t) * .5 * Math.exp(-t * 16);  // the thump
  }
  for (let pops = 0; pops < 34; pops++) {
    const at = Math.floor((.08 + Math.random() * (NEEDLE_SECONDS - .2)) * rate), loud = .04 + Math.random() ** 3 * .22;
    for (let i = 0; i < rate * .004 && at + i < length; i++) sound[at + i] += (Math.random() * 2 - 1) * loud * Math.exp(-i / (rate * .0008));
  }
  for (let i = 0; i < rate * .25; i++) sound[length - 1 - i] *= i / (rate * .25);  // fade to nothing
  return buffer;
}

function dropNeedle() {  // resolves once it is silent again
  if (!needleSound.on || speaker?.state !== 'running') return Promise.resolve();
  return new Promise(resolve => {
    landing = speaker.createBufferSource();
    landing.buffer = crackle ??= makeCrackle();
    landing.connect(speaker.destination);
    landing.onended = () => { landing = null; resolve(); };
    landing.start();
  });
}

// Whether the jukebox plays in a random order. Records always play in theirs.
const shuffle = {
  get on() { try { return localStorage.getItem('jukebox-shuffle') === 'on'; } catch { return false; } },
  set on(wanted) { try { localStorage.setItem('jukebox-shuffle', wanted ? 'on' : 'off'); } catch { /* not remembered */ } },
};

// What is playing. The room draws from these fields and calls these functions.
export const player = {
  playing: false,
  ended: false,
  cued: 0,               // where the needle goes down
  song: '', artist: '', cover: '',  // '' until Spotify says what it is playing
  changed() {},          // set by the room: something above changed
  async hush() {},       // set by the room: resolves once its own sounds are over

  // 0 to 1 through the record: where the arm is
  get progress() {
    if (player.ended) return 1;
    if (!song) return player.cued;
    const position = Math.min(song.duration, song.position + (player.playing ? performance.now() - song.at : 0));
    const whole = album?.tracks.reduce((sum, track) => sum + track.ms, 0);
    if (!whole || song.index < 0) return song.duration ? position / song.duration : 0;
    const before = album.tracks.slice(0, song.index).reduce((sum, track) => sum + track.ms, 0);
    return Math.min(1, (before + position) / whole);
  },

  // Call from the click itself: browsers only allow sound that a click asked for
  prepare() {
    sdk?.activateElement();
    if (needleSound.on) (speaker ??= new AudioContext()).resume();
  },

  get needleSound() { return needleSound.on; },
  set needleSound(wanted) {
    needleSound.on = wanted;
    if (!wanted) landing?.stop();
  },

  get shuffle() { return shuffle.on; },
  set shuffle(wanted) {
    shuffle.on = wanted;
    if (album?.list && album.asked && !elsewhere) {  // the song that is on carries on; what follows changes
      ask(`/shuffle?state=${wanted}&device_id=${device}`).catch(error => notice(error.message));
    }
    player.changed();
  },

  // Say which track a record will start from, before the arm goes over
  cue(tracks = [], from = 0) {
    const length = list => list.reduce((sum, track) => sum + track.ms, 0);
    player.cued = from ? length(tracks.slice(0, from)) / length(tracks) : 0;
  },

  // The needle is down: play the record from that track on. Without Spotify it turns silently.
  // A playlist from the jukebox ({ uri, list: true, songs: how many }) starts without a needle, at a random song if shuffled.
  async start(record, from = 0) {
    const mine = ++turn;
    Object.assign(player, { playing: true, ended: false, song: '', artist: '', cover: '' });
    song = null; elsewhere = false; album = null;
    player.changed();
    const quiet = Promise.all([player.hush(), record.list ? null : dropNeedle()]);
    if (status !== 'connected') { if (record.list) stopped(WHY_SILENT[status]); else notice(WHY_SILENT[status]); return; }
    if (!record.uri) { stopped("This record isn't on Spotify any more, so it can't be played."); return; }
    const [ready, tracks] = await Promise.all([
      openPlayer(), record.list ? [] : record.single ? [{ uri: record.uri, name: record.title, ms: 0 }] : fetchTracks(record.uri)]);
    await quiet;
    await pausing;
    if (mine !== turn) return;
    if (!ready) { player.playing = false; player.changed(); return; }  // openPlayer said why
    album = { uri: record.uri, single: record.single, list: record.list, tracks, heard: false, asked: 0 };
    if (record.list && shuffle.on) from = Math.floor(Math.random() * (record.songs || 1));
    try {
      await ask(`/play?device_id=${device ?? ready}`, record.single ? { uris: [record.uri], position_ms: 0 }
        : { context_uri: record.uri, offset: { position: from }, position_ms: 0 });
      if (mine !== turn) { if (!album) sdk.pause(); return; }  // taken off meanwhile
      album.asked = performance.now();
    } catch (error) {
      if (mine === turn) { album = null; stopped(error.message); }
      return;
    }
    try {  // a record plays in order, and everything plays once; if Spotify won't say so, it still plays
      await ask(`/shuffle?state=${Boolean(record.list && shuffle.on)}&device_id=${device ?? ready}`);
      await ask(`/repeat?state=off&device_id=${device ?? ready}`);
    } catch (error) { console.warn(error); }
  },

  // Pause or carry on. False if there is nothing to carry on with: start the record again.
  toggle() {
    if (!album && status !== 'connected') { player.playing = !player.playing; player.changed(); return true; }
    if (!album) return false;
    if (elsewhere) {
      ask('', { device_ids: [device], play: true }).catch(error => stopped(error.message));
      return true;
    }
    if (!album.heard) return true;  // still starting
    notice('');
    sdk.togglePlay();
    return true;
  },

  stop() {
    turn++;
    landing?.stop();
    if (album) pausing = Promise.resolve(sdk?.pause()).catch(() => {});
    album = song = null;
    Object.assign(player, { playing: false, ended: false, cued: 0, song: '', artist: '', cover: '' });
    player.changed();
  },

  get canSkip() { return Boolean(album?.heard) && !album.single && !elsewhere && !player.ended; },
  next() {
    if (!player.canSkip) return;
    if (song?.last) { sdk.pause(); finish(); } else sdk.nextTrack();
  },
  back() {  // like any player: to the start of the song first, then to the one before
    if (!player.canSkip || !song) return;
    const position = song.position + (player.playing ? performance.now() - song.at : 0);
    if (position > 3000 || song.first) sdk.seek(0); else sdk.previousTrack();
  },
};

export async function fetchTracks(uri) {
  try {
    const response = await fetch(`/room/tracks.json?album=${encodeURIComponent(uri)}`);
    return response.ok ? await response.json() : [];
  } catch { return []; }
}
