// The room's Spotify connection.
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
export async function token() {
  let answer;
  try {
    const response = await fetch('/room/token');
    answer = response.status === 403 ? { status: 'elsewhere' } : response.ok ? await response.json() : { status: 'offline' };
  } catch { answer = { status: 'offline' }; }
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
  return connected;
}

// What is playing. The room draws from these fields and calls these functions.
export const player = {
  playing: false,
  ended: false,
  progress: 0,          // 0 to 1 through the record: where the arm is
  changed() {},         // set by the room: something above changed
  start() { Object.assign(player, { playing: true, ended: false, progress: 0 }); player.changed(); },
  toggle() { player.playing = !player.playing; player.changed(); },
  stop() { Object.assign(player, { playing: false, ended: false, progress: 0 }); player.changed(); },
};
