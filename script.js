"use strict";

/**
 * Modern Music Player — Spotify-style, mobile-first, Orbit purple glass.
 *
 * Views: Home / Search / Library / Detail (album, artist, playlist,
 * liked songs, local playlist, device files). Playlists, liked songs and
 * saved albums live in localStorage; device audio files live in IndexedDB.
 * No account needed.
 *
 * Sources (all free, legal, no private key in the front-end):
 *  - local   : the 7 bundled full tracks in ./music (data.json).
 *  - file    : audio the user added from their own device (IndexedDB).
 *  - audius  : FULL-length tracks from the public Audius API. Artists
 *              publish there themselves, so /stream plays the whole song.
 *  - itunes  : the full commercial catalogue (songs, albums, artists —
 *              including Iranian music) via the public iTunes Search API.
 *              Playback there is a 30-second preview, labelled "30s"
 *              everywhere; no free legal API streams that catalogue in
 *              full, and previews are never sold as full tracks.
 */

const AUDIUS_APP_NAME = "ModernMusicPlayer";
const AUDIUS_FALLBACK_HOST = "https://discoveryprovider.audius.co";
const ITUNES_SEARCH_URL = "https://itunes.apple.com/search";
const ITUNES_LOOKUP_URL = "https://itunes.apple.com/lookup";
const SEARCH_LIMIT = 25;
const SEARCH_DEBOUNCE_MS = 450;
const FETCH_TIMEOUT_MS = 14000;
const FALLBACK_COVER = "./img/toonel2.jpg";
const HOME_ALBUM_TERMS = ["Mehrad Hidden", "Mohsen Yeganeh", "Shadmehr Aghili"];

const $ = (id) => document.getElementById(id);
const els = {
  brandSub: $("brandSub"),
  views: { home: $("view-home"), search: $("view-search"), library: $("view-library"), detail: $("view-detail") },
  navItems: [...document.querySelectorAll(".nav-item")],
  homePlaylists: $("homePlaylists"), homeAlbums: $("homeAlbums"),
  homeTracks: $("homeTracks"), homeStatus: $("homeStatus"),
  searchForm: $("searchForm"), searchInput: $("searchInput"), searchClear: $("searchClear"),
  searchStatus: $("searchStatus"), searchResults: $("searchResults"),
  chips: [...document.querySelectorAll(".chip")],
  libraryPlaylists: $("libraryPlaylists"), libraryAlbums: $("libraryAlbums"),
  likedCounts: [$("likedCount"), $("likedCount2")], filesCount: $("filesCount"),
  detailBack: $("detailBack"), detailHead: $("detailHead"),
  detailActions: $("detailActions"), detailStatus: $("detailStatus"), detailBody: $("detailBody"),
  playerCard: $("nowPlaying"), npClose: $("npClose"), statusText: $("statusText"),
  cover: $("cover"), coverGlow: $("coverGlow"), bufferSpinner: $("bufferSpinner"),
  trackName: $("trackName"), artistName: $("artistName"), sourceBadge: $("sourceBadge"),
  queueHint: $("queueHint"), progress: $("progress"), progressFill: $("progressFill"),
  progressThumb: $("progressThumb"), currentTime: $("currentTime"), totalTime: $("totalTime"),
  playBtn: $("playBtn"), prevBtn: $("prevBtn"), nextBtn: $("nextBtn"),
  shuffleBtn: $("shuffleBtn"), repeatBtn: $("repeatBtn"), likeBtn: $("likeBtn"),
  npAddBtn: $("npAddBtn"), themeToggle: $("themeToggle"),
  mini: $("miniPlayer"), miniOpen: $("miniOpen"), miniCover: $("miniCover"),
  miniTitle: $("miniTitle"), miniArtist: $("miniArtist"),
  miniPlayBtn: $("miniPlayBtn"), miniNextBtn: $("miniNextBtn"),
  miniProgressFill: $("miniProgressFill"),
  sheet: $("sheet"), sheetBackdrop: $("sheetBackdrop"),
  sheetTitle: $("sheetTitle"), sheetBody: $("sheetBody"),
  toast: $("toast"), fileInput: $("fileInput"),
};

const audio = new Audio();
audio.preload = "metadata";

/**
 * @typedef {{id:string,title:string,artist:string,artistId:?string,
 *   album:?string,albumId:?string,cover:string,src:string,duration:string,
 *   source:"local"|"file"|"audius"|"itunes"}} Track
 */

let localTracks = [];
let fileTracks = [];          // device files (src = object URL, fileId set)
let queue = [];               // tracks next/prev walks through
let currentTrack = null;
let isPlaying = false;
let isBuffering = false;
let shuffle = false;
let currentView = "home";
let detailStack = [];         // for Back navigation between detail pages
let searchFilter = "all";
let searchTimer = null;
let requestId = 0;
let audiusHostPromise = null;
let homeLoaded = false;

/* ---------------------------------------------------------- safe storage */
const storage = {
  get(key) { try { return window.localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { window.localStorage.setItem(key, value); } catch { /* ignore */ } },
};
function loadJson(key, fallback) {
  try {
    const parsed = JSON.parse(storage.get(key) || "null");
    return parsed ?? fallback;
  } catch { return fallback; }
}
function saveJson(key, value) { storage.set(key, JSON.stringify(value)); }

/* Embedded copy of data.json: fetch fails on file://, playlist must show. */
const EMBEDDED_LOCAL_TRACKS = [
  { id: 0, track: "Ghale", artist: "Mehrad Hidden", duration: "5:39", src: "./music/01Ghale.mp3", cover: "./img/toonel2.jpg" },
  { id: 1, track: "Kaj", artist: "Mehrad Hidden", duration: "3:53", src: "./music/02Kaj.mp3", cover: "./img/zoozanaghe.jpg" },
  { id: 2, track: "Farmoon", artist: "Mehrad Hidden", duration: "7:49", src: "./music/03Farmoon.mp3", cover: "./img/toonel.jpg" },
  { id: 3, track: "Raftam Too Delesh", artist: "Mehrad Hidden", duration: "3:36", src: "./music/04Raftam Too Delesh.mp3", cover: "./img/zoozanaghe.jpg" },
  { id: 4, track: "Kafi Nist", artist: "Mehrad Hidden", duration: "3:34", src: "./music/05Kaafi Nist.mp3", cover: "./img/bozorg.jpg" },
  { id: 5, track: "Sabok", artist: "Mehrad Hidden", duration: "5:00", src: "./music/06Sabok.mp3", cover: "./img/toonel2.jpg" },
  { id: 6, track: "Yeki Dige", artist: "Mehrad Hidden", duration: "4:32", src: "./music/07Yeki Dige.mp3", cover: "./img/bozorg.jpg" },
];

function toLocalTrack(t) {
  return {
    id: `local:${t.src}`, title: t.track, artist: t.artist,
    artistId: null, album: "My Playlist", albumId: null,
    cover: t.cover, src: t.src, duration: t.duration, source: "local",
  };
}

/* ------------------------------------------- library state (localStorage) */
/** @type {Track[]} liked songs, newest first */
let likedTracks = loadJson("mmp-liked", []);
/** @type {{id:string,name:string,tracks:Track[],createdAt:number}[]} */
let playlists = loadJson("mmp-playlists", []);
/** @type {{id:string,title:string,artist:string,artistId:?string,cover:string,year:?string}[]} */
let savedAlbums = loadJson("mmp-albums", []);

const persistLibrary = () => {
  saveJson("mmp-liked", likedTracks);
  saveJson("mmp-playlists", playlists);
  saveJson("mmp-albums", savedAlbums);
  renderLibraryMeta();
};
const isLiked = (track) => likedTracks.some((t) => t.id === track.id);

/* ---------------------------------------------------------------- helpers */
function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}
const esc = (s) => String(s ?? "");

let toastTimer = null;
function toast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, 2600);
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally { clearTimeout(timer); }
}

function sourceLabel(track) {
  if (track.source === "audius") return "Full track · Audius";
  if (track.source === "itunes") return "30s preview · iTunes";
  if (track.source === "file") return "Your file · full track";
  return "Local file · full track";
}
function badgeFor(track) {
  if (track.source === "audius") return ["FULL", "full"];
  if (track.source === "itunes") return ["30s", "preview"];
  return ["FULL", "local"];
}
function offlineMessage() {
  return navigator.onLine
    ? "The music service did not respond. Check your connection and try again."
    : "You appear to be offline. Your library and local tracks still work.";
}
function setStatusEl(el, message, { error = false, retry = null } = {}) {
  el.replaceChildren();
  if (message) el.append(document.createTextNode(message));
  if (retry) {
    el.append(document.createElement("br"));
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "retry-btn"; btn.textContent = "Try again";
    btn.addEventListener("click", retry);
    el.append(btn);
  }
  el.classList.toggle("error", error);
  el.hidden = !message;
}

/* ------------------------------------------------------------------- APIs */
function audiusHost() {
  if (!audiusHostPromise) {
    audiusHostPromise = fetchJson("https://api.audius.co")
      .then((data) => (Array.isArray(data.data) && data.data[0]) || AUDIUS_FALLBACK_HOST)
      .catch(() => AUDIUS_FALLBACK_HOST);
  }
  return audiusHostPromise;
}
function audiusTrack(t, host) {
  return {
    id: `audius:${t.id}`,
    title: t.title || "Unknown title",
    artist: t.user?.name || "Unknown artist",
    artistId: t.user?.id ? `audius-user:${t.user.id}` : null,
    album: null, albumId: null,
    cover: t.artwork?.["480x480"] || t.artwork?.["150x150"] || FALLBACK_COVER,
    src: `${host}/v1/tracks/${t.id}/stream?app_name=${AUDIUS_APP_NAME}`,
    duration: formatTime(t.duration),
    source: "audius",
  };
}
async function audiusGet(path, params = {}) {
  const host = await audiusHost();
  const query = new URLSearchParams({ ...params, app_name: AUDIUS_APP_NAME });
  const data = await fetchJson(`${host}/v1/${path}?${query}`);
  return { host, data: data.data || [] };
}
async function audiusTracks(path, params) {
  const { host, data } = await audiusGet(`tracks/${path}`, params);
  return data.filter((t) => t.is_streamable !== false && t.id).map((t) => audiusTrack(t, host));
}

function itunesTrack(r) {
  return {
    id: `itunes:${r.trackId}`,
    title: r.trackName || "Unknown title",
    artist: r.artistName || "Unknown artist",
    artistId: r.artistId ? `itunes-artist:${r.artistId}` : null,
    album: r.collectionName || null,
    albumId: r.collectionId ? `itunes-album:${r.collectionId}` : null,
    cover: (r.artworkUrl100 || "").replace("100x100", "600x600") || FALLBACK_COVER,
    src: r.previewUrl,
    duration: "0:30",
    source: "itunes",
  };
}
function itunesAlbum(r) {
  return {
    id: `itunes-album:${r.collectionId}`,
    title: r.collectionName || "Unknown album",
    artist: r.artistName || "Unknown artist",
    artistId: r.artistId ? `itunes-artist:${r.artistId}` : null,
    cover: (r.artworkUrl100 || "").replace("100x100", "600x600") || FALLBACK_COVER,
    year: r.releaseDate ? String(r.releaseDate).slice(0, 4) : null,
    trackCount: r.trackCount || null,
  };
}
async function itunesSearch(term, entity, limit = SEARCH_LIMIT) {
  const params = new URLSearchParams({ term, media: "music", entity, limit: String(limit) });
  const data = await fetchJson(`${ITUNES_SEARCH_URL}?${params}`);
  return data.results || [];
}
async function itunesLookup(id, entity, limit = 100) {
  const params = new URLSearchParams({ id, entity, limit: String(limit) });
  const data = await fetchJson(`${ITUNES_LOOKUP_URL}?${params}`);
  return data.results || [];
}

/* ------------------------------------------------------------- navigation */
const VIEW_TITLES = { home: "Home", search: "Search", library: "Your Library", detail: "" };
function showView(name) {
  currentView = name;
  Object.entries(els.views).forEach(([key, el]) => el.classList.toggle("is-active", key === name));
  els.navItems.forEach((item) =>
    item.classList.toggle("is-active", item.dataset.nav === name));
  if (VIEW_TITLES[name]) els.brandSub.textContent = VIEW_TITLES[name];
  els.views[name].scrollTop = 0;
  if (name === "home") loadHome();
  if (name === "library") renderLibrary();
}

/* ---------------------------------------------------------- track rendering */
/**
 * Render a track list into `container`. Clicking a row plays it with this
 * list as the queue. `context` may carry {playlistId} or {fileList:true}
 * so the row menu can offer removal.
 */
function renderTracks(container, tracks, context = {}) {
  container.replaceChildren();
  tracks.forEach((track, index) => {
    const wrap = document.createElement("li");
    wrap.className = "track-wrap";

    const row = document.createElement("button");
    row.type = "button";
    row.className = "track";
    row.style.animationDelay = `${Math.min(index, 12) * 28}ms`;
    row.dataset.trackId = track.id;
    const isCurrent = currentTrack && track.id === currentTrack.id;
    if (isCurrent) row.classList.add("active");
    if (isCurrent && isPlaying) row.classList.add("playing");
    row.setAttribute("aria-label", `Play ${track.title} by ${track.artist}`);

    const cover = document.createElement("img");
    cover.className = "track-cover"; cover.src = track.cover || FALLBACK_COVER;
    cover.alt = ""; cover.loading = "lazy";
    cover.addEventListener("error", () => { cover.src = FALLBACK_COVER; }, { once: true });

    const meta = document.createElement("span"); meta.className = "track-meta";
    const title = document.createElement("span"); title.className = "track-title"; title.textContent = track.title;
    const artist = document.createElement("span"); artist.className = "track-artist";
    artist.textContent = track.album && context.showAlbum ? `${track.artist} · ${track.album}` : track.artist;
    meta.append(title, artist);

    const eq = document.createElement("span"); eq.className = "eq"; eq.setAttribute("aria-hidden", "true");
    eq.append(...[1, 2, 3, 4].map(() => document.createElement("span")));

    const side = document.createElement("span"); side.className = "track-side";
    const duration = document.createElement("span"); duration.className = "track-duration"; duration.textContent = track.duration;
    const [badgeText, badgeClass] = badgeFor(track);
    const badge = document.createElement("span");
    badge.className = `track-badge ${badgeClass}`; badge.textContent = badgeText;
    side.append(duration, badge);

    row.append(cover, meta, eq, side);
    row.addEventListener("click", () => playFromList(tracks, index));

    const menuBtn = document.createElement("button");
    menuBtn.type = "button"; menuBtn.className = "track-menu-btn";
    menuBtn.textContent = "⋯";
    menuBtn.setAttribute("aria-label", `Options for ${track.title}`);
    menuBtn.addEventListener("click", () => openTrackMenu(track, context));

    wrap.append(row, menuBtn);
    container.append(wrap);
  });
}

function refreshPlayingRows() {
  document.querySelectorAll(".track").forEach((row) => {
    const isCurrent = Boolean(currentTrack && row.dataset.trackId === currentTrack.id);
    row.classList.toggle("active", isCurrent);
    row.classList.toggle("playing", isCurrent && isPlaying);
  });
}

function albumCard(album, index = 0) {
  const card = document.createElement("button");
  card.type = "button"; card.className = "card";
  card.style.animationDelay = `${Math.min(index, 10) * 45}ms`;
  const img = document.createElement("img");
  img.src = album.cover || FALLBACK_COVER; img.alt = ""; img.loading = "lazy";
  img.addEventListener("error", () => { img.src = FALLBACK_COVER; }, { once: true });
  const strong = document.createElement("strong"); strong.textContent = album.title;
  const small = document.createElement("small");
  small.textContent = album.year ? `${album.artist} · ${album.year}` : album.artist;
  card.append(img, strong, small);
  card.addEventListener("click", () => openAlbum(album));
  return card;
}
function playlistCard(playlist, index = 0) {
  const card = document.createElement("button");
  card.type = "button"; card.className = "card";
  card.style.animationDelay = `${Math.min(index, 10) * 45}ms`;
  const first = playlist.tracks[0];
  if (first?.cover) {
    const img = document.createElement("img");
    img.src = first.cover; img.alt = ""; img.loading = "lazy";
    img.addEventListener("error", () => { img.src = FALLBACK_COVER; }, { once: true });
    card.append(img);
  } else {
    const art = document.createElement("span"); art.className = "card-art"; art.textContent = "♪";
    card.append(art);
  }
  const strong = document.createElement("strong"); strong.textContent = playlist.name;
  const small = document.createElement("small"); small.textContent = `${playlist.tracks.length} songs`;
  card.append(strong, small);
  card.addEventListener("click", () => openPlaylist(playlist.id));
  return card;
}
function emptyNote(text) {
  const p = document.createElement("p"); p.className = "empty-note"; p.textContent = text; return p;
}

/* ------------------------------------------------------------------ player */
function loadTrack(track) {
  currentTrack = track;
  audio.src = track.src;
  els.cover.src = track.cover || FALLBACK_COVER;
  els.cover.alt = `${track.title} cover`;
  els.coverGlow.src = track.cover || FALLBACK_COVER;
  els.trackName.textContent = track.title;
  els.artistName.textContent = track.artist;
  els.sourceBadge.textContent = sourceLabel(track);
  els.sourceBadge.className = `source-badge ${track.source === "itunes" ? "preview" : track.source === "audius" ? "" : "local"}`;
  els.currentTime.textContent = "0:00";
  els.totalTime.textContent = track.duration || "0:00";
  setProgress(0);
  setLikedUi(isLiked(track));
  els.miniCover.src = track.cover || FALLBACK_COVER;
  els.miniTitle.textContent = track.title;
  els.miniArtist.textContent = track.artist;
  els.mini.hidden = false;
  refreshPlayingRows();
  updateQueueHint();
  updateMediaSession();
}
function queueIndex() {
  return currentTrack ? queue.findIndex((t) => t.id === currentTrack.id) : -1;
}
function updateQueueHint() {
  if (!currentTrack) { els.queueHint.textContent = ""; return; }
  const i = queueIndex();
  els.queueHint.textContent = i >= 0 ? `${i + 1} of ${queue.length} in queue` : "";
}
async function playFromList(tracks, index) {
  let track = tracks[index];
  if (!track) return;
  // Device-file tracks stored in playlists/likes keep only their fileId;
  // resolve the live object URL from the device library before playing.
  if (track.source === "file" && !track.src) {
    const live = fileTracks.find((t) => t.id === track.id);
    if (!live) { toast("That file is no longer on this device"); return; }
    track = live;
    tracks = tracks.map((t) => (t.id === track.id ? live : t));
  }
  queue = tracks;
  if (currentTrack && track.id === currentTrack.id && audio.src) { togglePlay(); updateQueueHint(); return; }
  loadTrack(track);
  await startPlayback();
}
async function startPlayback() {
  setBuffering(true);
  try { await audio.play(); }
  catch { setBuffering(false); setPlaying(false); }
}
function setPlaying(playing) {
  isPlaying = playing;
  els.playerCard.classList.toggle("is-playing", playing);
  els.mini.classList.toggle("is-playing", playing);
  els.playBtn.setAttribute("aria-label", playing ? "Pause" : "Play");
  els.miniPlayBtn.setAttribute("aria-label", playing ? "Pause" : "Play");
  els.statusText.textContent = isBuffering ? "Buffering…" : playing ? "Now Playing" : "Paused";
  refreshPlayingRows();
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = playing ? "playing" : "paused";
}
function setBuffering(buffering) {
  isBuffering = buffering;
  els.playerCard.classList.toggle("is-buffering", buffering);
  els.mini.classList.toggle("is-buffering", buffering);
  els.bufferSpinner.hidden = !buffering;
  els.statusText.textContent = buffering ? "Buffering…" : isPlaying ? "Now Playing" : "Paused";
}
function togglePlay() {
  if (!currentTrack) { if (queue.length) playFromList(queue, 0); return; }
  if (audio.paused) startPlayback(); else audio.pause();
}
function stepTrack(offset) {
  if (!queue.length) return;
  const i = queueIndex();
  let next;
  if (shuffle && offset > 0 && queue.length > 1) {
    do { next = Math.floor(Math.random() * queue.length); } while (next === i);
  } else if (i < 0) next = offset > 0 ? 0 : queue.length - 1;
  else next = (i + offset + queue.length) % queue.length;
  playFromList(queue, next);
}
function setProgress(percent) {
  const clamped = Math.min(100, Math.max(0, percent));
  els.progressFill.style.width = `${clamped}%`;
  els.progressThumb.style.left = `${clamped}%`;
  els.miniProgressFill.style.width = `${clamped}%`;
  els.progress.setAttribute("aria-valuenow", String(Math.round(clamped)));
}
function seekTo(clientX) {
  if (!Number.isFinite(audio.duration) || audio.duration === 0) return;
  const rect = els.progress.getBoundingClientRect();
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  audio.currentTime = ratio * audio.duration;
  els.currentTime.textContent = formatTime(audio.currentTime);
  setProgress(ratio * 100);
}

/* Media Session: lock-screen / notification controls */
function updateMediaSession() {
  if (!("mediaSession" in navigator) || !currentTrack) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.title, artist: currentTrack.artist,
      album: currentTrack.album || sourceLabel(currentTrack),
      artwork: currentTrack.cover ? [{ src: currentTrack.cover, sizes: "512x512", type: "image/jpeg" }] : [],
    });
  } catch { /* best effort */ }
}
function initMediaSessionHandlers() {
  if (!("mediaSession" in navigator)) return;
  const set = (action, handler) => { try { navigator.mediaSession.setActionHandler(action, handler); } catch { /* unsupported */ } };
  set("play", () => startPlayback());
  set("pause", () => audio.pause());
  set("nexttrack", () => stepTrack(1));
  set("previoustrack", () => stepTrack(-1));
  set("seekbackward", (d) => { audio.currentTime = Math.max(0, audio.currentTime - (d.seekOffset || 10)); });
  set("seekforward", (d) => { if (Number.isFinite(audio.duration)) audio.currentTime = Math.min(audio.duration, audio.currentTime + (d.seekOffset || 10)); });
  set("seekto", (d) => { if (Number.isFinite(d.seekTime)) audio.currentTime = d.seekTime; });
}
function updatePositionState() {
  if (!("mediaSession" in navigator) || !navigator.mediaSession.setPositionState) return;
  if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
  try {
    navigator.mediaSession.setPositionState({
      duration: audio.duration, playbackRate: audio.playbackRate,
      position: Math.min(audio.currentTime, audio.duration),
    });
  } catch { /* best effort */ }
}

/* Like / theme */
function setLikedUi(liked) { els.likeBtn.setAttribute("aria-pressed", String(liked)); }
function toggleLike(track = currentTrack) {
  if (!track) return;
  if (isLiked(track)) {
    likedTracks = likedTracks.filter((t) => t.id !== track.id);
    toast("Removed from Liked Songs");
  } else {
    likedTracks.unshift({ ...track, src: track.source === "file" ? "" : track.src });
    toast("Added to Liked Songs");
  }
  persistLibrary();
  if (currentTrack && track.id === currentTrack.id) setLikedUi(isLiked(track));
}
function toggleTheme() {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  storage.set("mmp-theme", root.dataset.theme);
  document.querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", root.dataset.theme === "dark" ? "#0b0714" : "#efeafd");
}

/* -------------------------------------------------------------- sheet menu */
function openSheet(title, buildBody) {
  els.sheetTitle.textContent = title;
  els.sheetBody.replaceChildren();
  buildBody(els.sheetBody);
  els.sheet.hidden = false;
  els.sheetBackdrop.hidden = false;
}
function closeSheet() { els.sheet.hidden = true; els.sheetBackdrop.hidden = true; }
function sheetItem(icon, label, onClick, danger = false) {
  const btn = document.createElement("button");
  btn.type = "button"; btn.className = `sheet-item${danger ? " danger" : ""}`;
  const ico = document.createElement("span"); ico.className = "sheet-ico"; ico.textContent = icon;
  const text = document.createElement("span"); text.textContent = label;
  btn.append(ico, text);
  btn.addEventListener("click", onClick);
  return btn;
}

function openTrackMenu(track, context = {}) {
  openSheet(`${track.title} — ${track.artist}`, (body) => {
    body.append(sheetItem(isLiked(track) ? "♥" : "♡",
      isLiked(track) ? "Remove from Liked Songs" : "Add to Liked Songs",
      () => { toggleLike(track); closeSheet(); refreshDetailIfNeeded(); }));
    body.append(sheetItem("＋", "Add to playlist", () => openAddToPlaylist(track)));
    if (track.artistId) body.append(sheetItem("🎤", `Go to artist · ${track.artist}`,
      () => { closeSheet(); openArtist(track.artistId, track.artist, track.cover); }));
    if (track.albumId) body.append(sheetItem("💿", `Go to album · ${track.album || ""}`,
      () => { closeSheet(); openAlbum({ id: track.albumId, title: track.album, artist: track.artist, artistId: track.artistId, cover: track.cover }); }));
    if (context.playlistId) body.append(sheetItem("✕", "Remove from this playlist", () => {
      const playlist = playlists.find((p) => p.id === context.playlistId);
      if (playlist) {
        playlist.tracks = playlist.tracks.filter((t) => t.id !== track.id);
        persistLibrary(); toast("Removed from playlist");
      }
      closeSheet(); refreshDetailIfNeeded();
    }, true));
    if (context.fileList && track.fileId) body.append(sheetItem("🗑", "Delete file from device library", async () => {
      await deleteDeviceFile(track.fileId);
      closeSheet(); refreshDetailIfNeeded();
    }, true));
  });
}

function openAddToPlaylist(track) {
  openSheet(`Add “${track.title}” to…`, (body) => {
    body.append(sheetItem("＋", "New playlist", () => openCreatePlaylist((playlist) => {
      addToPlaylist(playlist, track);
    })));
    if (!playlists.length) body.append(emptyNote("No playlists yet — create your first one."));
    playlists.forEach((playlist) => {
      const has = playlist.tracks.some((t) => t.id === track.id);
      body.append(sheetItem(has ? "✓" : "♪",
        `${playlist.name} · ${playlist.tracks.length} songs${has ? " (already in)" : ""}`,
        () => { if (!has) addToPlaylist(playlist, track); closeSheet(); }));
    });
  });
}
function addToPlaylist(playlist, track) {
  playlist.tracks.push({ ...track, src: track.source === "file" ? "" : track.src });
  persistLibrary();
  toast(`Added to ${playlist.name}`);
  closeSheet();
}
function openCreatePlaylist(onCreated = null) {
  openSheet("New playlist", (body) => {
    const input = document.createElement("input");
    input.className = "sheet-input"; input.type = "text";
    input.placeholder = "Playlist name"; input.maxLength = 60;
    input.setAttribute("aria-label", "Playlist name");
    const actions = document.createElement("div"); actions.className = "sheet-actions";
    const cancel = document.createElement("button");
    cancel.type = "button"; cancel.className = "ghost-btn"; cancel.textContent = "Cancel";
    cancel.addEventListener("click", closeSheet);
    const create = document.createElement("button");
    create.type = "button"; create.className = "primary-btn"; create.textContent = "Create";
    const submit = () => {
      const name = input.value.trim() || `My Playlist ${playlists.length + 1}`;
      const playlist = { id: `pl:${Date.now()}`, name, tracks: [], createdAt: Date.now() };
      playlists.unshift(playlist);
      persistLibrary();
      toast(`Playlist “${name}” created`);
      closeSheet();
      if (onCreated) onCreated(playlist); else renderLibrary(), loadHome(true);
    };
    create.addEventListener("click", submit);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
    actions.append(cancel, create);
    body.append(input, actions);
    setTimeout(() => input.focus(), 60);
  });
}
function confirmSheet(title, message, confirmLabel, onConfirm) {
  openSheet(title, (body) => {
    body.append(emptyNote(message));
    const actions = document.createElement("div"); actions.className = "sheet-actions";
    const cancel = document.createElement("button");
    cancel.type = "button"; cancel.className = "ghost-btn"; cancel.textContent = "Cancel";
    cancel.addEventListener("click", closeSheet);
    const confirm = document.createElement("button");
    confirm.type = "button"; confirm.className = "primary-btn"; confirm.textContent = confirmLabel;
    confirm.addEventListener("click", () => { closeSheet(); onConfirm(); });
    actions.append(cancel, confirm);
    body.append(actions);
  });
}

/* ------------------------------------------------------------ detail pages */
let currentDetail = null; // {kind, ...} so menus can refresh it
function refreshDetailIfNeeded() {
  if (currentView !== "detail" || !currentDetail) return;
  const d = currentDetail;
  if (d.kind === "playlist") openPlaylist(d.id, { replace: true });
  else if (d.kind === "liked") openLiked({ replace: true });
  else if (d.kind === "files") openFiles({ replace: true });
  renderLibraryMeta();
}
function enterDetail(detail, { replace = false } = {}) {
  if (!replace && currentView === "detail" && currentDetail) detailStack.push(currentDetail);
  if (currentView !== "detail") detailStack = [];
  currentDetail = detail;
  showView("detail");
  els.brandSub.textContent = detail.title || "";
}
function detailHero({ cover, art, title, sub, meta, round = false }) {
  els.detailHead.replaceChildren();
  const hero = document.createElement("div");
  hero.className = `detail-hero${round ? " round" : ""}`;
  if (cover) {
    const img = document.createElement("img");
    img.src = cover; img.alt = "";
    img.addEventListener("error", () => { img.src = FALLBACK_COVER; }, { once: true });
    hero.append(img);
  } else {
    const span = document.createElement("span"); span.className = "hero-art"; span.textContent = art || "♪";
    hero.append(span);
  }
  const box = document.createElement("div");
  const h2 = document.createElement("h2"); h2.textContent = title;
  box.append(h2);
  if (sub) { const p = document.createElement("p"); p.className = "hero-sub"; p.textContent = sub; box.append(p); }
  if (meta) { const p = document.createElement("p"); p.className = "hero-meta"; p.textContent = meta; box.append(p); }
  hero.append(box);
  els.detailHead.append(hero);
}
function detailButtons(buttons) {
  els.detailActions.replaceChildren();
  buttons.forEach(({ label, primary, danger, saved, onClick }) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = primary ? "primary-btn" : `ghost-btn${danger ? " danger" : ""}${saved ? " saved" : ""}`;
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    els.detailActions.append(btn);
  });
}
function detailTrackList(tracks, context = {}) {
  els.detailBody.replaceChildren();
  if (!tracks.length) {
    els.detailBody.append(emptyNote(context.emptyText || "Nothing here yet."));
    return;
  }
  const ul = document.createElement("ul");
  ul.className = "track-list flow";
  renderTracks(ul, tracks, context);
  els.detailBody.append(ul);
}
const playAllButton = (tracks) => ({
  label: "▶ Play", primary: true,
  onClick: () => { if (tracks.length) playFromList(tracks, 0); },
});
const shuffleButton = (tracks) => ({
  label: "⇄ Shuffle",
  onClick: () => {
    if (!tracks.length) return;
    shuffle = true; els.shuffleBtn.setAttribute("aria-pressed", "true");
    playFromList(tracks, Math.floor(Math.random() * tracks.length));
  },
});

function openLiked(opts = {}) {
  enterDetail({ kind: "liked", title: "Liked Songs" }, opts);
  detailHero({ art: "♥", title: "Liked Songs", sub: "Your favourites, in one place", meta: `${likedTracks.length} songs` });
  detailButtons([playAllButton(likedTracks), shuffleButton(likedTracks)]);
  setStatusEl(els.detailStatus, "");
  detailTrackList(likedTracks, { showAlbum: true, emptyText: "No liked songs yet. Tap the heart on any song and it lands here." });
}
function openLocal(opts = {}) {
  enterDetail({ kind: "local", title: "My Playlist" }, opts);
  detailHero({ cover: "./img/toonel2.jpg", title: "My Playlist", sub: "Mehrad Hidden · local files", meta: `${localTracks.length} tracks · full length` });
  detailButtons([playAllButton(localTracks), shuffleButton(localTracks)]);
  setStatusEl(els.detailStatus, "");
  detailTrackList(localTracks);
}
function openFiles(opts = {}) {
  enterDetail({ kind: "files", title: "My Files" }, opts);
  detailHero({ art: "📁", title: "My Files", sub: "Audio stored on this device", meta: `${fileTracks.length} files · full length` });
  detailButtons([
    playAllButton(fileTracks), shuffleButton(fileTracks),
    { label: "＋ Add audio files", onClick: () => els.fileInput.click() },
  ]);
  setStatusEl(els.detailStatus, "");
  detailTrackList(fileTracks, { fileList: true, emptyText: "No files yet. Add audio from your device and it stays here, offline, in your library." });
}
function openPlaylist(id, opts = {}) {
  const playlist = playlists.find((p) => p.id === id);
  if (!playlist) { showView("library"); return; }
  enterDetail({ kind: "playlist", id, title: playlist.name }, opts);
  detailHero({
    cover: playlist.tracks[0]?.cover, art: "♪", title: playlist.name,
    sub: "Your playlist", meta: `${playlist.tracks.length} songs`,
  });
  detailButtons([
    playAllButton(playlist.tracks), shuffleButton(playlist.tracks),
    { label: "✎ Rename", onClick: () => openRenamePlaylist(playlist) },
    { label: "🗑 Delete", danger: true, onClick: () =>
      confirmSheet("Delete playlist?", `“${playlist.name}” and its ${playlist.tracks.length} songs will be removed from your library.`, "Delete", () => {
        playlists = playlists.filter((p) => p.id !== id);
        persistLibrary(); toast("Playlist deleted"); showView("library");
      }) },
  ]);
  setStatusEl(els.detailStatus, "");
  detailTrackList(playlist.tracks, { playlistId: id, showAlbum: true, emptyText: "This playlist is empty. Use ⋯ on any song to add it here." });
}
function openRenamePlaylist(playlist) {
  openSheet("Rename playlist", (body) => {
    const input = document.createElement("input");
    input.className = "sheet-input"; input.type = "text"; input.value = playlist.name; input.maxLength = 60;
    const actions = document.createElement("div"); actions.className = "sheet-actions";
    const cancel = document.createElement("button");
    cancel.type = "button"; cancel.className = "ghost-btn"; cancel.textContent = "Cancel";
    cancel.addEventListener("click", closeSheet);
    const save = document.createElement("button");
    save.type = "button"; save.className = "primary-btn"; save.textContent = "Save";
    save.addEventListener("click", () => {
      playlist.name = input.value.trim() || playlist.name;
      persistLibrary(); closeSheet(); openPlaylist(playlist.id, { replace: true });
    });
    actions.append(cancel, save);
    body.append(input, actions);
    setTimeout(() => input.focus(), 60);
  });
}

function toggleSavedAlbum(album) {
  if (savedAlbums.some((a) => a.id === album.id)) {
    savedAlbums = savedAlbums.filter((a) => a.id !== album.id);
    toast("Album removed from library");
  } else {
    savedAlbums.unshift({ id: album.id, title: album.title, artist: album.artist, artistId: album.artistId, cover: album.cover, year: album.year });
    toast("Album saved to library");
  }
  persistLibrary();
}
async function openAlbum(album, opts = {}) {
  const numericId = String(album.id).replace("itunes-album:", "");
  enterDetail({ kind: "album", id: album.id, title: album.title }, opts);
  detailHero({
    cover: album.cover, title: album.title, sub: album.artist,
    meta: [album.year, album.trackCount ? `${album.trackCount} songs` : null, "30s previews"].filter(Boolean).join(" \u00b7 "),
  });
  const saveButton = () => ({
    label: savedAlbums.some((a) => a.id === album.id) ? "✓ Saved in Library" : "＋ Save album",
    saved: savedAlbums.some((a) => a.id === album.id),
    onClick: () => { toggleSavedAlbum(album); openAlbum(album, { replace: true }); },
  });
  const artistButton = album.artistId
    ? [{ label: `🎤 ${album.artist}`, onClick: () => openArtist(album.artistId, album.artist, album.cover) }]
    : [];
  detailButtons([saveButton(), ...artistButton]);
  els.detailBody.replaceChildren();
  setStatusEl(els.detailStatus, "Loading album tracks\u2026");
  const myRequest = ++requestId;
  try {
    const results = await itunesLookup(numericId, "song");
    if (myRequest !== requestId) return;
    const tracks = results.filter((r) => r.wrapperType === "track" && r.previewUrl).map(itunesTrack);
    setStatusEl(els.detailStatus, tracks.length ? "" : "No playable previews on this album.");
    detailButtons([playAllButton(tracks), shuffleButton(tracks), saveButton(), ...artistButton]);
    detailTrackList(tracks);
  } catch {
    if (myRequest !== requestId) return;
    setStatusEl(els.detailStatus, offlineMessage(), { error: true, retry: () => openAlbum(album, { replace: true }) });
  }
}

async function openArtist(artistId, artistName, coverHint, opts = {}) {
  enterDetail({ kind: "artist", id: artistId, title: artistName }, opts);
  els.detailBody.replaceChildren();
  detailButtons([]);

  if (String(artistId).startsWith("audius-user:")) {
    detailHero({ cover: coverHint, art: "🎤", title: artistName, sub: "Artist · Audius", meta: "Full tracks", round: true });
    setStatusEl(els.detailStatus, "Loading full tracks…");
    const myRequest = ++requestId;
    try {
      const userId = String(artistId).replace("audius-user:", "");
      const { host, data } = await audiusGet(`users/${userId}/tracks`, { limit: "50" });
      if (myRequest !== requestId) return;
      const tracks = data.filter((t) => t.is_streamable !== false && t.id).map((t) => audiusTrack(t, host));
      setStatusEl(els.detailStatus, tracks.length ? "" : "No full tracks from this artist yet.");
      detailButtons([playAllButton(tracks), shuffleButton(tracks)]);
      detailTrackList(tracks);
    } catch {
      if (myRequest !== requestId) return;
      setStatusEl(els.detailStatus, offlineMessage(), { error: true, retry: () => openArtist(artistId, artistName, coverHint, { replace: true }) });
    }
    return;
  }

  // iTunes artist: top songs + albums from the catalogue.
  detailHero({ cover: coverHint, art: "🎤", title: artistName, sub: "Artist", meta: "Catalogue · 30s previews", round: true });
  setStatusEl(els.detailStatus, "Loading artist…");
  const myRequest = ++requestId;
  const numericId = String(artistId).replace("itunes-artist:", "");
  try {
    const [songResults, albumResults] = await Promise.all([
      itunesLookup(numericId, "song", 50),
      itunesLookup(numericId, "album", 50),
    ]);
    if (myRequest !== requestId) return;
    const tracks = songResults.filter((r) => r.wrapperType === "track" && r.previewUrl).map(itunesTrack);
    const albums = albumResults.filter((r) => r.wrapperType === "collection").map(itunesAlbum);
    const heroCover = tracks[0]?.cover || albums[0]?.cover || coverHint;
    detailHero({ cover: heroCover, art: "🎤", title: artistName, sub: "Artist", meta: `${albums.length} albums · catalogue previews 30s`, round: true });
    detailButtons([playAllButton(tracks), shuffleButton(tracks)]);
    setStatusEl(els.detailStatus, tracks.length || albums.length ? "" : "Nothing found for this artist in the catalogue.");
    els.detailBody.replaceChildren();
    if (tracks.length) {
      const head = document.createElement("div"); head.className = "section-head";
      head.innerHTML = "<h2>Top Songs</h2>";
      const ul = document.createElement("ul"); ul.className = "track-list flow";
      renderTracks(ul, tracks, { showAlbum: true });
      els.detailBody.append(head, ul);
    }
    if (albums.length) {
      const head = document.createElement("div"); head.className = "section-head";
      head.innerHTML = "<h2>Albums</h2>";
      const row = document.createElement("div"); row.className = "card-row";
      albums.forEach((album, i) => row.append(albumCard(album, i)));
      els.detailBody.append(head, row);
    }
  } catch {
    if (myRequest !== requestId) return;
    setStatusEl(els.detailStatus, offlineMessage(), { error: true, retry: () => openArtist(artistId, artistName, coverHint, { replace: true }) });
  }
}

/* -------------------------------------------------------------------- home */
async function loadHome(force = false) {
  renderHomePlaylists();
  renderLibraryMeta();
  if (homeLoaded && !force) return;
  homeLoaded = true;

  // Albums for you: catalogue albums from Iranian artists the user loves.
  els.homeAlbums.replaceChildren(emptyNote("Loading albums…"));
  try {
    const perTerm = await Promise.all(HOME_ALBUM_TERMS.map((term) =>
      itunesSearch(term, "album", 6).catch(() => [])));
    const seen = new Set();
    const albums = perTerm.flat().map(itunesAlbum).filter((a) => {
      if (seen.has(a.id)) return false;
      seen.add(a.id); return true;
    }).slice(0, 14);
    els.homeAlbums.replaceChildren();
    if (albums.length) albums.forEach((album, i) => els.homeAlbums.append(albumCard(album, i)));
    else els.homeAlbums.append(emptyNote("Albums will appear here when you're online."));
  } catch {
    els.homeAlbums.replaceChildren(emptyNote("Albums will appear here when you're online."));
  }

  // Trending full tracks (Audius).
  setStatusEl(els.homeStatus, "Loading trending full tracks…");
  try {
    const tracks = await audiusTracks("trending", { limit: "15" });
    setStatusEl(els.homeStatus, tracks.length ? "" : "No trending tracks right now.");
    renderTracks(els.homeTracks, tracks);
  } catch {
    setStatusEl(els.homeStatus, offlineMessage(), { error: true, retry: () => loadHome(true) });
    els.homeTracks.replaceChildren();
  }
}
function renderHomePlaylists() {
  els.homePlaylists.replaceChildren();
  if (!playlists.length) {
    els.homePlaylists.append(emptyNote("No playlists yet. Tap + New and build your own mix."));
    return;
  }
  playlists.forEach((playlist, i) => els.homePlaylists.append(playlistCard(playlist, i)));
}

/* ----------------------------------------------------------------- library */
function renderLibraryMeta() {
  const label = `${likedTracks.length} song${likedTracks.length === 1 ? "" : "s"}`;
  els.likedCounts.forEach((el) => { if (el) el.textContent = label; });
  if (els.filesCount) els.filesCount.textContent =
    fileTracks.length ? `${fileTracks.length} files on this device` : "Audio from this device";
}
function renderLibrary() {
  renderLibraryMeta();
  els.libraryPlaylists.replaceChildren();
  if (!playlists.length) els.libraryPlaylists.append(emptyNote("No playlists yet — tap + Playlist to create one."));
  playlists.forEach((playlist, i) => {
    const row = document.createElement("button");
    row.type = "button"; row.className = "lib-row";
    row.style.animationDelay = `${Math.min(i, 10) * 40}ms`;
    const first = playlist.tracks[0];
    if (first?.cover) {
      const img = document.createElement("img");
      img.className = "lib-thumb"; img.src = first.cover; img.alt = ""; img.loading = "lazy";
      img.addEventListener("error", () => { img.src = FALLBACK_COVER; }, { once: true });
      row.append(img);
    } else {
      const span = document.createElement("span");
      span.className = "lib-thumb playlist-thumb"; span.textContent = "♪";
      row.append(span);
    }
    const meta = document.createElement("span"); meta.className = "lib-meta";
    const strong = document.createElement("strong"); strong.textContent = playlist.name;
    const small = document.createElement("small"); small.textContent = `Playlist · ${playlist.tracks.length} songs`;
    meta.append(strong, small);
    row.append(meta);
    row.addEventListener("click", () => openPlaylist(playlist.id));
    els.libraryPlaylists.append(row);
  });

  els.libraryAlbums.replaceChildren();
  if (!savedAlbums.length) els.libraryAlbums.append(emptyNote("No saved albums yet. Open any album and tap Save album."));
  savedAlbums.forEach((album, i) => els.libraryAlbums.append(albumCard(album, i)));
}


/* Persian names return zero results from the iTunes catalogue (Iranian
   artists are registered in Latin script), so map famous names first. */
const PERSIAN_ARTIST_ALIASES = {
  "محسن یگانه": "Mohsen Yeganeh", "مهراد هیدن": "Mehrad Hidden",
  "شادمهر عقیلی": "Shadmehr Aghili", "محسن چاوشی": "Mohsen Chavoshi",
  "رضا صادقی": "Reza Sadeghi", "بابک جهانبخش": "Babak Jahanbakhsh",
  "احسان خواجه امیری": "Ehsan Khajeh Amiri", "علی زند وکیلی": "Ali Zand Vakili",
  "علیرضا قربانی": "Alireza Ghorbani", "همایون شجریان": "Homayoun Shajarian",
  "محمدرضا شجریان": "Mohammad Reza Shajarian", "گوگوش": "Googoosh",
  "داریوش": "Dariush", "ابی": "Ebi", "معین": "Moein", "هایده": "Hayedeh",
  "مهستی": "Mahasti", "سیاوش قمیشی": "Siavash Ghomayshi",
  "فرامرز اصلانی": "Faramarz Aslani", "کوروش یغمایی": "Kourosh Yaghmaei",
  "رضا یزدانی": "Reza Yazdani", "مازیار فلاحی": "Maziar Fallahi",
  "بهنام بانی": "Behnam Bani", "حمید هیراد": "Hamid Hiraad",
  "راغب": "Ragheb", "گرشا رضایی": "Garsha Rezaei", "مهدی احمدوند": "Mehdi Ahmadvand",
  "علی یاسینی": "Ali Yasini", "سینا درخشنده": "Sina Derakhshandeh",
  "امیر تتلو": "Amir Tataloo", "یاس": "Yas", "هیچکس": "Hichkas",
  "زدبازی": "Zedbazi", "سهراب ام جی": "Sohrab MJ", "پیشرو": "Pishro",
  "بهزاد لیتو": "Behzad Leito", "سیجل": "Sijal", "عرفان": "Erfan",
  "شایع": "Shayea", "پوریا پوتک": "Pooria Putak", "دورچی": "Dorcci",
  "آرمین زارعی": "Armin Zarei", "ساسی": "Sasy", "تتلو": "Amir Tataloo",
  "مهراد": "Mehrad Hidden", "یگانه": "Mohsen Yeganeh", "چاوشی": "Mohsen Chavoshi",
  "شادمهر": "Shadmehr Aghili", "قمیشی": "Siavash Ghomayshi",
};
function normalizeSearchTerm(term) {
  let out = term.trim();
  for (const [fa, latin] of Object.entries(PERSIAN_ARTIST_ALIASES)) {
    if (out.includes(fa)) out = out.split(fa).join(latin);
  }
  return out;
}

/* ------------------------------------------------------------------ search */
async function runSearch() {
  const rawTerm = els.searchInput.value.trim();
  const term = normalizeSearchTerm(rawTerm);
  const myRequest = ++requestId;
  if (!term) {
    els.searchResults.replaceChildren();
    setStatusEl(els.searchStatus, "Search the full catalogue — songs, albums and artists, including Iranian music. Catalogue songs play as 30-second previews; full tracks are marked FULL.");
    return;
  }
  setStatusEl(els.searchStatus, `Searching for “${rawTerm}”…`);
  els.searchResults.replaceChildren();

  const wantSongs = searchFilter === "all" || searchFilter === "songs";
  const wantAlbums = searchFilter === "all" || searchFilter === "albums";
  const wantArtists = searchFilter === "all" || searchFilter === "artists";

  const [songRes, albumRes, artistRes, fullRes] = await Promise.allSettled([
    wantSongs ? itunesSearch(term, "song") : Promise.resolve([]),
    wantAlbums ? itunesSearch(term, "album", 14) : Promise.resolve([]),
    wantArtists ? itunesSearch(term, "musicArtist", 10) : Promise.resolve([]),
    wantSongs ? audiusTracks("search", { query: term, limit: "10" }) : Promise.resolve([]),
  ]);
  if (myRequest !== requestId) return;

  const songs = songRes.status === "fulfilled"
    ? songRes.value.filter((r) => r.previewUrl).map(itunesTrack) : [];
  const albums = albumRes.status === "fulfilled" ? albumRes.value.map(itunesAlbum) : [];
  const artists = artistRes.status === "fulfilled"
    ? artistRes.value.filter((r) => r.artistId).map((r) => ({
        id: `itunes-artist:${r.artistId}`, name: r.artistName,
        genre: r.primaryGenreName || "Artist",
      })) : [];
  const fullTracks = fullRes.status === "fulfilled" ? fullRes.value : [];

  const anyFailed = [songRes, albumRes, artistRes].some((r) => r.status === "rejected");
  if (!songs.length && !albums.length && !artists.length && !fullTracks.length) {
    setStatusEl(els.searchStatus,
      anyFailed ? offlineMessage() : `Nothing found for “${rawTerm}”. Try another song, album or artist.`,
      { error: anyFailed, retry: anyFailed ? runSearch : null });
    return;
  }
  setStatusEl(els.searchStatus, "");

  const frag = document.createDocumentFragment();
  const section = (title, note) => {
    const head = document.createElement("div"); head.className = "section-head";
    const h2 = document.createElement("h2"); h2.textContent = title;
    head.append(h2);
    if (note) { const s = document.createElement("span"); s.className = "section-note"; s.textContent = note; head.append(s); }
    frag.append(head);
  };

  if (artists.length) {
    section("Artists");
    const row = document.createElement("div"); row.className = "artist-row";
    // Borrow a cover from the artist's albums/songs when we have one.
    artists.forEach((artist, i) => {
      const cover = albums.find((a) => a.artistId === artist.id)?.cover
        || songs.find((s) => s.artistId === artist.id)?.cover;
      const card = document.createElement("button");
      card.type = "button"; card.className = "artist-card";
      card.style.animationDelay = `${Math.min(i, 10) * 45}ms`;
      if (cover) {
        const img = document.createElement("img");
        img.src = cover; img.alt = ""; img.loading = "lazy";
        img.addEventListener("error", () => { img.src = FALLBACK_COVER; }, { once: true });
        card.append(img);
      } else {
        const art = document.createElement("span");
        art.className = "artist-art"; art.textContent = (artist.name || "?").trim().charAt(0).toUpperCase();
        card.append(art);
      }
      const strong = document.createElement("strong"); strong.textContent = artist.name;
      const small = document.createElement("small"); small.textContent = artist.genre;
      card.append(strong, small);
      card.addEventListener("click", () => openArtist(artist.id, artist.name, cover));
      row.append(card);
    });
    frag.append(row);
  }
  if (albums.length) {
    section("Albums", "tap to open");
    const row = document.createElement("div"); row.className = "card-row";
    albums.forEach((album, i) => row.append(albumCard(album, i)));
    frag.append(row);
  }
  if (fullTracks.length) {
    section("Full Tracks", "Audius · whole song");
    const ul = document.createElement("ul"); ul.className = "track-list flow";
    renderTracks(ul, fullTracks);
    frag.append(ul);
  }
  if (songs.length) {
    section("Songs", "iTunes · 30s previews");
    const ul = document.createElement("ul"); ul.className = "track-list flow";
    renderTracks(ul, songs, { showAlbum: true });
    frag.append(ul);
  }
  els.searchResults.replaceChildren(frag);
}
function onSearchInput() {
  const term = els.searchInput.value.trim();
  els.searchClear.hidden = !term;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, SEARCH_DEBOUNCE_MS);
}

/* ------------------------------------------------------- device files (IDB) */
const IDB_NAME = "modern-music-player";
const IDB_STORE = "files";
function idbOpen() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) { reject(new Error("no indexedDB")); return; }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbAll() {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const req = db.transaction(IDB_STORE, "readonly").objectStore(IDB_STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}
async function idbPut(record) {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
async function idbDelete(id) {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
function fileRecordToTrack(record) {
  return {
    id: `file:${record.id}`, fileId: record.id,
    title: record.title, artist: record.artist || "Your file",
    artistId: null, album: "My Files", albumId: null,
    cover: FALLBACK_COVER, src: URL.createObjectURL(record.blob),
    duration: record.duration || "", source: "file",
  };
}
async function loadDeviceFiles() {
  try {
    const records = await idbAll();
    fileTracks = records
      .sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0))
      .map(fileRecordToTrack);
  } catch { fileTracks = []; }
  renderLibraryMeta();
}
async function addDeviceFiles(fileList) {
  const files = [...fileList].filter((f) => f.type.startsWith("audio/") || /\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i.test(f.name));
  if (!files.length) { toast("No audio files selected"); return; }
  let added = 0;
  for (const file of files) {
    const title = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim() || "Untitled";
    const record = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      title, artist: "Your file", blob: file, duration: "", addedAt: Date.now(),
    };
    try {
      await idbPut(record);
      fileTracks.push(fileRecordToTrack(record));
      added += 1;
    } catch { /* quota / private mode: skip this file */ }
  }
  renderLibraryMeta();
  toast(added ? `${added} file${added === 1 ? "" : "s"} added to My Files` : "Could not store those files on this device");
  if (currentView === "detail" && currentDetail?.kind === "files") openFiles({ replace: true });
}
async function deleteDeviceFile(fileId) {
  try { await idbDelete(fileId); } catch { /* still drop from UI */ }
  fileTracks = fileTracks.filter((t) => t.fileId !== fileId);
  renderLibraryMeta();
  toast("File deleted");
}

/* -------------------------------------------------------------------- init */
async function init() {
  const savedTheme = storage.get("mmp-theme");
  if (savedTheme) {
    document.documentElement.dataset.theme = savedTheme;
    document.querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", savedTheme === "dark" ? "#0b0714" : "#efeafd");
  }

  try {
    const response = await fetch("./data.json");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data) || !data.length) throw new Error("empty playlist");
    localTracks = data.map(toLocalTrack);
  } catch {
    localTracks = EMBEDDED_LOCAL_TRACKS.map(toLocalTrack);
  }

  // Migrate old likes (a set of src strings) into liked track objects.
  const oldLikes = loadJson("mmp-likes", null);
  if (Array.isArray(oldLikes) && oldLikes.length && !likedTracks.length) {
    likedTracks = localTracks.filter((t) => oldLikes.includes(t.src));
    saveJson("mmp-liked", likedTracks);
  }

  queue = localTracks;
  if (queue.length) loadTrack(queue[0]); // preload first track, paused
  initMediaSessionHandlers();
  renderLibraryMeta();
  loadDeviceFiles();
  loadHome();
}

/* ------------------------------------------------------------------ events */
els.playBtn.addEventListener("click", togglePlay);
els.miniPlayBtn.addEventListener("click", togglePlay);
els.nextBtn.addEventListener("click", () => stepTrack(1));
els.miniNextBtn.addEventListener("click", () => stepTrack(1));
els.prevBtn.addEventListener("click", () => {
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  stepTrack(-1);
});
els.themeToggle.addEventListener("click", toggleTheme);
els.likeBtn.addEventListener("click", () => toggleLike());
els.npAddBtn.addEventListener("click", () => { if (currentTrack) openAddToPlaylist(currentTrack); });
els.artistName.addEventListener("click", () => {
  if (!currentTrack) return;
  if (currentTrack.artistId) { closeNowPlaying(); openArtist(currentTrack.artistId, currentTrack.artist, currentTrack.cover); }
  else toast(currentTrack.artist);
});
els.shuffleBtn.addEventListener("click", () => {
  shuffle = !shuffle;
  els.shuffleBtn.setAttribute("aria-pressed", String(shuffle));
});
els.repeatBtn.addEventListener("click", () => {
  audio.loop = !audio.loop;
  els.repeatBtn.setAttribute("aria-pressed", String(audio.loop));
});

els.navItems.forEach((item) => item.addEventListener("click", () => {
  const nav = item.dataset.nav;
  if (nav === "playing") { openNowPlaying(); return; }
  closeNowPlaying();
  detailStack = []; currentDetail = null;
  showView(nav);
  if (nav === "search") setTimeout(() => els.searchInput.focus(), 80);
}));

document.querySelectorAll("[data-open]").forEach((btn) =>
  btn.addEventListener("click", () => {
    if (btn.dataset.open === "liked") openLiked();
    if (btn.dataset.open === "local") openLocal();
    if (btn.dataset.open === "files") openFiles();
  }));
$("newPlaylistBtn").addEventListener("click", () => openCreatePlaylist());
$("newPlaylistBtn2").addEventListener("click", () => openCreatePlaylist());

els.detailBack.addEventListener("click", () => {
  const previous = detailStack.pop();
  if (!previous) { currentDetail = null; showView("home"); return; }
  currentDetail = null;
  if (previous.kind === "playlist") openPlaylist(previous.id, { replace: true });
  else if (previous.kind === "liked") openLiked({ replace: true });
  else if (previous.kind === "local") openLocal({ replace: true });
  else if (previous.kind === "files") openFiles({ replace: true });
  else if (previous.kind === "album") openAlbum({ id: previous.id, title: previous.title, artist: "", cover: FALLBACK_COVER }, { replace: true });
  else if (previous.kind === "artist") openArtist(previous.id, previous.title, FALLBACK_COVER, { replace: true });
  else showView("home");
});

els.searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  clearTimeout(searchTimer);
  runSearch();
  els.searchInput.blur();
});
els.searchInput.addEventListener("input", onSearchInput);
els.searchClear.addEventListener("click", () => {
  els.searchInput.value = "";
  onSearchInput();
  els.searchInput.focus();
});
els.chips.forEach((chip) => chip.addEventListener("click", () => {
  searchFilter = chip.dataset.filter;
  els.chips.forEach((c) => c.setAttribute("aria-selected", String(c === chip)));
  if (els.searchInput.value.trim()) runSearch();
}));

els.fileInput.addEventListener("change", () => {
  addDeviceFiles(els.fileInput.files);
  els.fileInput.value = "";
});

els.sheetBackdrop.addEventListener("click", closeSheet);

/* Now Playing sheet */
function openNowPlaying() {
  els.playerCard.classList.add("open");
  if (window.innerWidth < 900) document.body.style.overflow = "hidden";
}
function closeNowPlaying() {
  els.playerCard.classList.remove("open");
  document.body.style.overflow = "";
}
els.miniOpen.addEventListener("click", openNowPlaying);
els.npClose.addEventListener("click", closeNowPlaying);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") { closeNowPlaying(); closeSheet(); }
  if (event.code === "Space" && !/INPUT|BUTTON|TEXTAREA/.test(document.activeElement?.tagName || "")) {
    event.preventDefault();
    togglePlay();
  }
});
let swipeStartY = null;
els.playerCard.addEventListener("touchstart", (event) => {
  swipeStartY = els.playerCard.scrollTop === 0 ? event.touches[0].clientY : null;
}, { passive: true });
els.playerCard.addEventListener("touchend", (event) => {
  if (swipeStartY === null) return;
  if (event.changedTouches[0].clientY - swipeStartY > 90) closeNowPlaying();
  swipeStartY = null;
}, { passive: true });

/* Seek */
let seeking = false;
els.progress.addEventListener("pointerdown", (event) => {
  seeking = true;
  try { els.progress.setPointerCapture(event.pointerId); } catch { /* synthetic pointer */ }
  seekTo(event.clientX);
});
els.progress.addEventListener("pointermove", (event) => { if (seeking) seekTo(event.clientX); });
els.progress.addEventListener("pointerup", () => { seeking = false; });
els.progress.addEventListener("pointercancel", () => { seeking = false; });
els.progress.addEventListener("keydown", (event) => {
  if (!Number.isFinite(audio.duration)) return;
  if (event.key === "ArrowRight") audio.currentTime = Math.min(audio.duration, audio.currentTime + 5);
  if (event.key === "ArrowLeft") audio.currentTime = Math.max(0, audio.currentTime - 5);
});

els.cover.addEventListener("error", () => {
  if (!els.cover.src.endsWith("toonel2.jpg")) els.cover.src = FALLBACK_COVER;
});
els.miniCover.addEventListener("error", () => {
  if (!els.miniCover.src.endsWith("toonel2.jpg")) els.miniCover.src = FALLBACK_COVER;
});

audio.addEventListener("play", () => { setBuffering(false); setPlaying(true); });
audio.addEventListener("playing", () => setBuffering(false));
audio.addEventListener("waiting", () => setBuffering(true));
audio.addEventListener("pause", () => { setBuffering(false); setPlaying(false); });
audio.addEventListener("ended", () => { if (!audio.loop) stepTrack(1); });
audio.addEventListener("loadedmetadata", () => {
  els.totalTime.textContent = formatTime(audio.duration);
  if (currentTrack && !currentTrack.duration) currentTrack.duration = formatTime(audio.duration);
  updatePositionState();
});
audio.addEventListener("timeupdate", () => {
  els.currentTime.textContent = formatTime(audio.currentTime);
  if (audio.duration) setProgress((audio.currentTime / audio.duration) * 100);
  updatePositionState();
});
audio.addEventListener("error", () => {
  if (!audio.src || !currentTrack) return;
  setBuffering(false);
  setPlaying(false);
  els.statusText.textContent = "Couldn't play";
  toast(`“${currentTrack.title}” could not be streamed`);
});

init();

/* ---------- PWA: install button + service worker ---------- */
(function setupPwa() {
  const installBtn = $("installBtn");
  const installHint = $("installHint");
  if (!installBtn) return;

  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  const isIos =
    /iphone|ipad|ipod/i.test(window.navigator.userAgent) ||
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);

  let deferredPrompt = null;
  const hideInstall = () => {
    installBtn.hidden = true;
    if (installHint) installHint.hidden = true;
  };

  if (isStandalone) hideInstall();
  else if (isIos) installBtn.hidden = false; // manual Add to Home Screen

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
    if (!isStandalone) installBtn.hidden = false;
  });

  installBtn.addEventListener("click", async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      try {
        const choice = await deferredPrompt.userChoice;
        if (choice && choice.outcome === "accepted") hideInstall();
      } catch { /* dismissed; keep the button */ }
      deferredPrompt = null;
      return;
    }
    if (installHint) installHint.hidden = !installHint.hidden;
  });

  window.addEventListener("appinstalled", hideInstall);
  window.matchMedia("(display-mode: standalone)")
    .addEventListener?.("change", (event) => { if (event.matches) hideInstall(); });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => {
        /* file:// or unsupported: the player still works */
      });
    });
  }
})();
