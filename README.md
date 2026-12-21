## 🎵 Modern Music Player

A Spotify-style music player built with **React + Vite + TypeScript + Tailwind CSS**,
using **shadcn/ui** copy-in components (Button, Card, Input, Badge, Skeleton, Avatar)
in a purple glass Orbit-style theme with rhythmic playback animation.

Live: https://music.orbitor.ir

### Features
- Home / Search / Library / Profile, album pages, artist pages, playlists, Liked Songs
- Local profile with editable name/avatar (emoji or photo), stats, quick access and settings — no account, everything stays on the device
- Playlists (create/rename/delete), saved albums, liked songs, device audio files (IndexedDB, offline)
- Catalogue search (songs/albums/artists) via the iTunes Search API, including Persian→Latin
  normalization for Iranian artists; catalogue songs play as 30-second previews (`30s` badge)
- Full-length tracks via the Audius public API (`FULL` badge) plus 7 bundled local tracks
- Mini player + full-screen Now Playing, Media Session (lock-screen controls), shuffle/repeat
- Installable PWA with a purple Orbit-style logo; service worker forces fresh deploys

### Develop
```bash
npm install
npm run dev
```

### Build & deploy (Cloudflare Pages)
Cloudflare Pages serves this repo with an **empty build command** and the **repo root**
as output, so the production build is committed at the root:

```bash
npm run build:pages   # vite build (entry: app.html) + copy dist -> index.html + assets/
```

Commit the result to `main` and Cloudflare Pages redeploys automatically.
No dashboard build settings need to change. `_headers` keeps `sw.js`/`index.html`
uncached so Android/PWA users always get the fresh version, while hashed
`assets/*` are cached immutably.

### Structure
- `src/App.tsx` — app shell, views (Home/Search/Library/Profile/Album/Artist/Playlist/Liked), centralized player state
- `src/components/player.tsx` — TrackRow, MiniPlayer, NowPlaying, cover fallback
- `src/components/ui/` — shadcn/ui components
- `src/lib/core.ts` — iTunes/Audius APIs, Persian normalization, storage, IndexedDB files
- `app.html` — Vite entry template (root `index.html` is the built output)
