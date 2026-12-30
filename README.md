main.py
-
Script used to connect to Spotify and return your top most played songs in a given time range (short,medium & long term), with the ability to create a playlist and a slideshow of these songs.

Also generates a heatmap of the covers of your most listened to song.

Flags
-
-r: --range - Time range for top tracks (Options: short_term, medium_term (default), long_term)

-l: --limit - Number of tracks to fetch (default: 50)

-p: --playlist - Generate a playlist for your top songs (off unless given, e.g. `python main.py -p`)

-s: --slideshow - Generate a slideshow for your top songs (off unless given)

Requires Spotify API access - WIP

Web app: getting started
-
1. `uv sync`, then `uv run python webapp.py` and open http://localhost:8080
2. Upload your Spotify export zip on the first screen (see the steps below for how to request it)

That's all you need for stats, top artists/songs/albums, the chart, CSV downloads, the share image and the first-played search.

Optional: a Spotify developer app adds cover art, artist photos, playlists and recent plays. Create an app at https://developer.spotify.com/dashboard, then put `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` and `SPOTIFY_REDIRECT_URI` in a `.env` file in this folder. The first time a Spotify feature is used, the terminal asks you to log in once.

Record room
-
Open http://localhost:8080/room (or "Record room" on the dashboard) for 3D boxes of your 25 most played albums (with EPs and compilations; a single isn't listed, but its plays count towards the album its song is on, here and in the dashboard's top albums) and 50 most played songs, in a late-night bar. You start at the door: click the records to walk over to them, or the armchair to sit down and look around while a record plays. The menu takes you to any other place, and "Back to the door" at the bottom brings you back. Sit still for a few seconds and the buttons fade so you can just listen; leave the room alone for a minute, with or without music, and it does the same from anywhere and slowly shows you round; move, tap or press a key to bring them back. The frames by the bar show your listening records. Quiet voices, and rain with distant thunder if it rains outside, fill the room until you put music on (M turns them off). A window on the right wall looks out on a city, with the time of day following your clock and the odd shooting star at night; choose "Always night", the hills, rain or snow when you are at it (click it, or choose "Window"). The globe by the record unit opens to show the whisky (click it, or choose "Whisky"). A calico cat sleeps at the end of the bar (click it, or choose "Cat"; click it there and it wakes for a moment). The cabinet under the records opens, too: click its doors, or at the records "Cabinet ↓" or the front edge of the counter. Click a table lamp, a candle or the neon sign to switch it; the room remembers. At the records, scroll, drag or use the arrow keys to flick through; click a record to pull it out, and again to see the back, where you can click a track to start from. Click a year on the calendar on the wall (or use the year list) to restock both boxes with one year and change the awards to match. While a record plays, lights behind the unit glow in the colour of its cover. The jukebox's outer lights do the same for each song of a playlist.

The jukebox in the far left corner holds your Spotify playlists, private ones included. Flick through them the same way, then click the one in the middle (or press Play) to hear it, in order or with Shuffle on. While it plays, the LED strip over the window shows the artist and song. A playlist takes the record off the turntable, and putting a record on stops the playlist. If you connected Spotify before the jukebox was added, press "Connect Spotify" once more so it may see your playlists.

Press Play to put a pulled-out record on the turntable. To hear it (Spotify Premium, on the computer running the app):
1. In your app's settings at https://developer.spotify.com/dashboard, add the Redirect URI `http://127.0.0.1:8080/room/callback`
2. Press "Connect Spotify" in the room and approve

This login is separate from the app's other one and is saved in `.cache-room`. Records played here count as normal Spotify streams.

Ask Claude about your listening
-
The app's numbers are available to Claude as MCP tools (summary, top artists/songs/albums, first played, plays per month, listening clock, records, find). They are read-only and answer from your local history. The dashboard's "Use with Claude" panel shows both setups below with this machine's paths filled in.

Claude Code (needs the web app running; only this machine can connect):

    claude mcp add --transport http spotify-history http://localhost:8080/mcp

Claude Desktop (starts its own copy, so the web app doesn't need to be running): add this to `~/Library/Application Support/Claude/claude_desktop_config.json`, replacing the two paths with the output of `which uv` and this folder's path, then restart Claude Desktop.

    {
      "mcpServers": {
        "spotify-history": {
          "command": "/absolute/path/to/uv",
          "args": ["--directory", "/absolute/path/to/SpotifyTopArtists", "run", "python", "mcp_server.py"]
        }
      }
    }

Then ask, for example, "Who was my top artist in 2019?"

SpotifyStreamingHistory.py
-
Script that takes Spotify's provided Extended Streaming History data and outputs users top songs, artists or albums for a given range.

Steps:
-
1. Visit https://www.spotify.com/uk/account/privacy/ and tick the Extended Streaming History box, then request your data.
2. Spotify will email you a zip folder of your streaming history
3. Extract this folder into the Spotify Top Artists directory. Any folder whose name starts with "Spotify Extended Streaming History" is read, so several exports can sit side by side.
4. Run the script with your preferred flags
5. Enjoy!

Only plays of 30 seconds or more are counted, matching how Spotify counts a stream.

Flags
-
-t: --type - Whether to show top songs, top artists, or top albums. Options - (artists, albums, songs; default: songs)

-y --year - Specify what year you would like to receive the data from. Options - (any year in your history, or "all" for entire streaming history, default: all)

-r --range - Number of items to show (default: 10)

-p --playlist - Create a playlist of your top songs (off unless given)

-f --first_played SONG ARTIST - Show when you first played a song, e.g. `-f "august" "Taylor Swift"`

-i --ignore ARTIST [ARTIST ...] - Artists to leave out of the results

Recent plays (between exports)
-
The Spotify API can return your last 50 plays, so plays since your last export can show up in the app without requesting a new one. This needs the `user-read-recently-played` scope, so the first run opens Spotify's login page once (re-login).

Run `uv run python recent_plays.py` (ideally every hour or so, since only the last 50 plays are available and older ones can't be fetched later). New plays are saved to `recent_plays.parquet` (gitignored) and merged with the export; plays already in the export are ignored. Recent plays have no duration, so they count as streams but add nothing to the listening hours.

Hourly import (macOS)
-
`launchd/com.spotifytopartists.recentplays.plist` runs `recent_plays.py --scheduled` every hour (and once when installed). `--scheduled` never opens a browser or asks for input: if the saved Spotify login is missing or too old, it writes "Spotify login needed" to the log and stops, so run `uv run python recent_plays.py` in a terminal once first. The plist in the repo says `PROJECT_DIR`; the install step below fills in this folder's absolute path. If you move the project, remove and install it again.

Install (run from this folder):

    sed "s|PROJECT_DIR|$(pwd)|g" launchd/com.spotifytopartists.recentplays.plist > ~/Library/LaunchAgents/com.spotifytopartists.recentplays.plist
    launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.spotifytopartists.recentplays.plist

Check it ran: `tail launchd/recent_plays.log` (one timestamped line per run).

Remove:

    launchctl bootout gui/$(id -u)/com.spotifytopartists.recentplays
    rm ~/Library/LaunchAgents/com.spotifytopartists.recentplays.plist
