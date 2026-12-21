"use strict";

/**
 * Modern Music Player — mobile-first.
 *
 * Sources:
 *  - local   : full tracks from ./music via data.json
 *  - audius  : FULL-length tracks from the public Audius API.
 *              No account or private key needed, only a self-declared
 *              app_name. Artists publish there under their own terms,
 *              so /v1/tracks/{id}/stream plays the whole song.
 *  - itunes  : 30-second previews from the public iTunes Search API.
 *              Mainstream catalogues are licence-locked, so no legal
 *              public API streams those in full; previews are labelled
 *              as previews everywhere, never as full tracks.
 *
 * Search defaults to Audius (full). If Audius has nothing playable for a
 * term, it falls back to iTunes previews and says so in the UI.
 */

const AUDIUS_APP_NAME = "ModernMusicPlayer";
const AUDIUS_FALLBACK_HOST = "https://discoveryprovider.audius.co";
const ITUNES_SEARCH_URL = "https://itunes.apple.com/search";
const SEARCH_LIMIT = 25;
const SEARCH_DEBOUNCE_MS = 450;
const FETCH_TIMEOUT_MS = 14000;
const FALLBACK_COVER = "./img/toonel2.jpg";

const els = {
  list: document.getElementById("trackList"),
  listTitle: document.getElementById("listTitle"),
  listHint: document.getElementById("listHint"),
  listStatus: document.getElementById("listStatus"),
  searchForm: document.getElementById("searchForm"),
  searchInput: document.getElementById("searchInput"),
  searchClear: document.getElementById("searchClear"),
  sourceTabs: [...document.querySelectorAll(".source-tab")],
  brandSub: document.getElementById("brandSub"),
  playerCard: document.getElementById("nowPlaying"),
  npClose: document.getElementById("npClose"),
  statusText: document.getElementById("statusText"),
  cover: document.getElementById("cover"),
  coverGlow: document.getElementById("coverGlow"),
  bufferSpinner: document.getElementById("bufferSpinner"),
  trackName: document.getElementById("trackName"),
  artistName: document.getElementById("artistName"),
  sourceBadge: document.getElementById("sourceBadge"),
  queueHint: document.getElementById("queueHint"),
  progress: document.getElementById("progress"),
  progressFill: document.getElementById("progressFill"),
  progressThumb: document.getElementById("progressThumb"),
  currentTime: document.getElementById("currentTime"),
  totalTime: document.getElementById("totalTime"),
  playBtn: document.getElementById("playBtn"),
  prevBtn: document.getElementById("prevBtn"),
  nextBtn: document.getElementById("nextBtn"),
  shuffleBtn: document.getElementById("shuffleBtn"),
  repeatBtn: document.getElementById("repeatBtn"),
  likeBtn: document.getElementById("likeBtn"),
  themeToggle: document.getElementById("themeToggle"),
  mini: document.getElementById("miniPlayer"),
  miniOpen: document.getElementById("miniOpen"),
  miniCover: document.getElementById("miniCover"),
  miniTitle: document.getElementById("miniTitle"),
  miniArtist: document.getElementById("miniArtist"),
  miniPlayBtn: document.getElementById("miniPlayBtn"),
  miniNextBtn: document.getElementById("miniNextBtn"),
  miniProgressFill: document.getElementById("miniProgressFill"),
  navItems: [...document.querySelectorAll(".nav-item")],
};

const audio = new Audio();
audio.preload = "metadata";

/**
 * @typedef {{title:string, artist:string, cover:string, src:string,
 *            duration:string, source:"local"|"audius"|"itunes"}} Track
 */

/** @type {Track[]} */
let localTracks = [];
/** @type {Track[]} tracks currently shown / queued */
let queue = [];
/** @type {Track|null} track loaded in the player (survives list changes) */
let currentTrack = null;
let currentIndex = -1; // index of currentTrack inside queue, -1 if not in it
let isPlaying = false;
let isBuffering = false;
let shuffle = false;
let source = "local"; // active source tab
let searchTimer = null;
let requestId = 0; // guards against out-of-order responses
let audiusHostPromise = null;


/* ---------------------------------------------------------- safe storage */
/* localStorage can throw (file://, private mode, blocked cookies, quota).
   Never let it kill the whole script: every access goes through here. */
const storage = {
  get(key) {
    try { return window.localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { window.localStorage.setItem(key, value); } catch { /* ignore */ }
  },
};

/* Embedded copy of data.json. fetch("./data.json") fails on file:// and in
   some in-app browsers; the local playlist must still show up. */
const EMBEDDED_LOCAL_TRACKS = [
  {
    "id": 0,
    "track": "Ghale",
    "artist": "Mehrad Hidden",
    "duration": "5:39",
    "src": "./music/01Ghale.mp3",
    "cover": "./img/toonel2.jpg"
  },
  {
    "id": 1,
    "track": "Kaj",
    "artist": "Mehrad Hidden",
    "duration": "3:53",
    "src": "./music/02Kaj.mp3",
    "cover": "./img/zoozanaghe.jpg"
  },
  {
    "id": 2,
    "track": "Farmoon",
    "artist": "Mehrad Hidden",
    "duration": "7:49",
    "src": "./music/03Farmoon.mp3",
    "cover": "./img/toonel.jpg"
  },
  {
    "id": 3,
    "track": "Raftam Too Delesh",
    "artist": "Mehrad Hidden",
    "duration": "3:36",
    "src": "./music/04Raftam Too Delesh.mp3",
    "cover": "./img/zoozanaghe.jpg"
  },
  {
    "id": 4,
    "track": "Kafi Nist",
    "artist": "Mehrad Hidden",
    "duration": "3:34",
    "src": "./music/05Kaafi Nist.mp3",
    "cover": "./img/bozorg.jpg"
  },
  {
    "id": 5,
    "track": "Sabok",
    "artist": "Mehrad Hidden",
    "duration": "5:00",
    "src": "./music/06Sabok.mp3",
    "cover": "./img/toonel2.jpg"
  },
  {
    "id": 6,
    "track": "Yeki Dige",
    "artist": "Mehrad Hidden",
    "duration": "4:32",
    "src": "./music/07Yeki Dige.mp3",
    "cover": "./img/bozorg.jpg"
  }
];

function toLocalTrack(t) {
  return {
    title: t.track,
    artist: t.artist,
    cover: t.cover,
    src: t.src,
    duration: t.duration,
    source: "local",
  };
}

const likes = (() => {
  try {
    const parsed = JSON.parse(storage.get("mmp-likes") || "[]");
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
})();

/* ---------------------------------------------------------------- helpers */

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function setStatus(message, { error = false, retry = null } = {}) {
  els.listStatus.replaceChildren();
  if (message) els.listStatus.append(document.createTextNode(message));
  if (retry) {
    els.listStatus.append(document.createElement("br"));
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "retry-btn";
    btn.textContent = "Try again";
    btn.addEventListener("click", retry);
    els.listStatus.append(btn);
  }
  els.listStatus.classList.toggle("error", error);
  els.listStatus.hidden = !message;
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function sourceLabel(track) {
  if (track.source === "audius") return "Full track · Audius";
  if (track.source === "itunes") return "30s preview · iTunes";
  return "Local file · full track";
}

/* ------------------------------------------------------------ track list */

function renderList() {
  els.list.replaceChildren();

  queue.forEach((track, index) => {
    const item = document.createElement("li");
    const row = document.createElement("button");
    row.type = "button";
    row.className = "track";
    row.style.animationDelay = `${Math.min(index, 12) * 28}ms`;
    row.dataset.index = index;
    const isCurrent = currentTrack && track.src === currentTrack.src;
    if (isCurrent) row.classList.add("active");
    if (isCurrent && isPlaying) row.classList.add("playing");
    row.setAttribute("aria-label", `Play ${track.title} by ${track.artist}`);

    const cover = document.createElement("img");
    cover.className = "track-cover";
    cover.src = track.cover || FALLBACK_COVER;
    cover.alt = "";
    cover.loading = "lazy";
    cover.addEventListener("error", () => { cover.src = FALLBACK_COVER; }, { once: true });

    const meta = document.createElement("span");
    meta.className = "track-meta";
    const title = document.createElement("span");
    title.className = "track-title";
    title.textContent = track.title;
    const artist = document.createElement("span");
    artist.className = "track-artist";
    artist.textContent = track.artist;
    meta.append(title, artist);

    const eq = document.createElement("span");
    eq.className = "eq";
    eq.setAttribute("aria-hidden", "true");
    eq.append(document.createElement("span"), document.createElement("span"), document.createElement("span"));

    const side = document.createElement("span");
    side.className = "track-side";
    const duration = document.createElement("span");
    duration.className = "track-duration";
    duration.textContent = track.duration;
    side.append(duration);
    if (track.source !== "local") {
      const badge = document.createElement("span");
      badge.className = `track-badge ${track.source === "audius" ? "full" : "preview"}`;
      badge.textContent = track.source === "audius" ? "FULL" : "30s";
      side.append(badge);
    }

    row.append(cover, meta, eq, side);
    row.addEventListener("click", () => playFromQueue(index));
    item.append(row);
    els.list.append(item);
  });

  syncCurrentIndex();
  updateQueueHint();
}

function syncCurrentIndex() {
  currentIndex = currentTrack ? queue.findIndex((t) => t.src === currentTrack.src) : -1;
}

function refreshListState() {
  els.list.querySelectorAll(".track").forEach((row) => {
    const track = queue[Number(row.dataset.index)];
    const isCurrent = Boolean(track && currentTrack && track.src === currentTrack.src);
    row.classList.toggle("active", isCurrent);
    row.classList.toggle("playing", isCurrent && isPlaying);
  });
}

function updateQueueHint() {
  if (!currentTrack) { els.queueHint.textContent = ""; return; }
  els.queueHint.textContent = currentIndex >= 0
    ? `${currentIndex + 1} of ${queue.length} in queue`
    : "Playing from another list";
}

/* ---------------------------------------------------------------- player */

function loadTrack(track) {
  currentTrack = track;
  audio.src = track.src;

  els.cover.src = track.cover || FALLBACK_COVER;
  els.cover.alt = `${track.title} cover`;
  els.coverGlow.src = track.cover || FALLBACK_COVER;
  els.trackName.textContent = track.title;
  els.artistName.textContent = track.artist;
  els.sourceBadge.textContent = sourceLabel(track);
  els.sourceBadge.classList.toggle("preview", track.source === "itunes");
  els.currentTime.textContent = "0:00";
  els.totalTime.textContent = track.duration || "0:00";
  setProgress(0);
  setLiked(likes.has(track.src));

  els.miniCover.src = track.cover || FALLBACK_COVER;
  els.miniTitle.textContent = track.title;
  els.miniArtist.textContent = track.artist;
  els.mini.hidden = false;

  syncCurrentIndex();
  refreshListState();
  updateQueueHint();
  updateMediaSession();
}

async function playFromQueue(index) {
  const track = queue[index];
  if (!track) return;
  if (currentTrack && track.src === currentTrack.src && audio.src) {
    togglePlay();
    return;
  }
  loadTrack(track);
  await startPlayback();
}

async function startPlayback() {
  setBuffering(true);
  try {
    await audio.play();
  } catch {
    // Autoplay rejection or a dead stream: stay paused, don't crash the UI.
    setBuffering(false);
    setPlaying(false);
  }
}

function setPlaying(playing) {
  isPlaying = playing;
  els.playerCard.classList.toggle("is-playing", playing);
  els.mini.classList.toggle("is-playing", playing);
  els.playBtn.setAttribute("aria-label", playing ? "Pause" : "Play");
  els.miniPlayBtn.setAttribute("aria-label", playing ? "Pause" : "Play");
  els.statusText.textContent = isBuffering ? "Buffering…" : playing ? "Now Playing" : "Paused";
  refreshListState();
  if ("mediaSession" in navigator) {
    navigator.mediaSession.playbackState = playing ? "playing" : "paused";
  }
}

function setBuffering(buffering) {
  isBuffering = buffering;
  els.playerCard.classList.toggle("is-buffering", buffering);
  els.mini.classList.toggle("is-buffering", buffering);
  els.bufferSpinner.hidden = !buffering;
  els.statusText.textContent = buffering ? "Buffering…" : isPlaying ? "Now Playing" : "Paused";
}

function togglePlay() {
  if (!currentTrack) {
    if (queue.length) playFromQueue(0);
    return;
  }
  if (audio.paused) startPlayback();
  else audio.pause();
}

/** Next/previous within the queue, wrapping around; shuffle-aware. */
function stepTrack(offset) {
  if (!queue.length) return;
  syncCurrentIndex();
  let next;
  if (shuffle && offset > 0 && queue.length > 1) {
    do { next = Math.floor(Math.random() * queue.length); } while (next === currentIndex);
  } else if (currentIndex < 0) {
    next = offset > 0 ? 0 : queue.length - 1;
  } else {
    next = (currentIndex + offset + queue.length) % queue.length;
  }
  playFromQueue(next);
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

/* ---------------------------------------------------------- media session */

/** Lock-screen / notification controls on Android Chrome. */
function updateMediaSession() {
  if (!("mediaSession" in navigator) || !currentTrack) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.title,
      artist: currentTrack.artist,
      album: sourceLabel(currentTrack),
      artwork: currentTrack.cover
        ? [{ src: currentTrack.cover, sizes: "512x512", type: "image/jpeg" }]
        : [],
    });
  } catch { /* artwork URL rejected — metadata is best-effort */ }
}

function initMediaSessionHandlers() {
  if (!("mediaSession" in navigator)) return;
  const set = (action, handler) => {
    try { navigator.mediaSession.setActionHandler(action, handler); } catch { /* unsupported */ }
  };
  set("play", () => startPlayback());
  set("pause", () => audio.pause());
  set("nexttrack", () => stepTrack(1));
  set("previoustrack", () => stepTrack(-1));
  set("seekbackward", (d) => { audio.currentTime = Math.max(0, audio.currentTime - (d.seekOffset || 10)); });
  set("seekforward", (d) => {
    if (Number.isFinite(audio.duration)) {
      audio.currentTime = Math.min(audio.duration, audio.currentTime + (d.seekOffset || 10));
    }
  });
  set("seekto", (d) => { if (Number.isFinite(d.seekTime)) audio.currentTime = d.seekTime; });
}

function updatePositionState() {
  if (!("mediaSession" in navigator) || !navigator.mediaSession.setPositionState) return;
  if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
  try {
    navigator.mediaSession.setPositionState({
      duration: audio.duration,
      playbackRate: audio.playbackRate,
      position: Math.min(audio.currentTime, audio.duration),
    });
  } catch { /* position state is best-effort */ }
}

/* ------------------------------------------------------------- like/theme */

function setLiked(liked) {
  els.likeBtn.setAttribute("aria-pressed", String(liked));
}

function toggleLike() {
  if (!currentTrack) return;
  const liked = !likes.has(currentTrack.src);
  if (liked) likes.add(currentTrack.src);
  else likes.delete(currentTrack.src);
  storage.set("mmp-likes", JSON.stringify([...likes]));
  setLiked(liked);
}

function toggleTheme() {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  storage.set("mmp-theme", root.dataset.theme);
  document.querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", root.dataset.theme === "dark" ? "#0e1116" : "#e9eef3");
}

/* -------------------------------------------------------------- Audius API */

/** Audius is a network of discovery nodes; ask for a healthy host once. */
function audiusHost() {
  if (!audiusHostPromise) {
    audiusHostPromise = fetchJson("https://api.audius.co")
      .then((data) => (Array.isArray(data.data) && data.data[0]) || AUDIUS_FALLBACK_HOST)
      .catch(() => AUDIUS_FALLBACK_HOST);
  }
  return audiusHostPromise;
}

async function audiusTracks(path, params) {
  const host = await audiusHost();
  const query = new URLSearchParams({ ...params, app_name: AUDIUS_APP_NAME });
  const data = await fetchJson(`${host}/v1/tracks/${path}?${query}`);
  return (data.data || [])
    .filter((t) => t.is_streamable !== false && t.id)
    .map((t) => ({
      title: t.title || "Unknown title",
      artist: t.user?.name || "Unknown artist",
      cover: t.artwork?.["480x480"] || t.artwork?.["150x150"] || FALLBACK_COVER,
      src: `${host}/v1/tracks/${t.id}/stream?app_name=${AUDIUS_APP_NAME}`,
      duration: formatTime(t.duration),
      source: "audius",
    }));
}

/* -------------------------------------------------------------- iTunes API */

async function itunesTracks(term) {
  const params = new URLSearchParams({
    term, media: "music", entity: "song", limit: String(SEARCH_LIMIT),
  });
  const data = await fetchJson(`${ITUNES_SEARCH_URL}?${params}`);
  return (data.results || [])
    .filter((r) => r.previewUrl)
    .map((r) => ({
      title: r.trackName || "Unknown title",
      artist: r.artistName || "Unknown artist",
      cover: (r.artworkUrl100 || "").replace("100x100", "600x600") || FALLBACK_COVER,
      src: r.previewUrl,
      duration: "0:30",
      source: "itunes",
    }));
}

/* ----------------------------------------------------------- source views */

function setSource(next, { focusSearch = false } = {}) {
  source = next;
  els.sourceTabs.forEach((tab) =>
    tab.setAttribute("aria-selected", String(tab.dataset.source === next)));
  els.navItems.forEach((item) =>
    item.classList.toggle("is-active", item.dataset.nav === (next === "local" ? "local" : "search")));
  els.brandSub.textContent =
    next === "audius" ? "Full tracks · Audius"
    : next === "itunes" ? "30s previews · iTunes"
    : "Your local playlist";
  refreshView();
  if (focusSearch) els.searchInput.focus();
}

function offlineMessage() {
  return navigator.onLine
    ? "The music service did not respond. Check your connection and try again."
    : "You appear to be offline. Reconnect, or open My Playlist for local tracks.";
}

async function refreshView() {
  const term = els.searchInput.value.trim();
  const myRequest = ++requestId;

  if (source === "local") {
    queue = term
      ? localTracks.filter((t) =>
          `${t.title} ${t.artist}`.toLowerCase().includes(term.toLowerCase()))
      : localTracks;
    els.listTitle.textContent = "My Playlist";
    els.listHint.textContent = `${queue.length} tracks · full`;
    setStatus(queue.length ? "" :
      term ? `No local track matches “${term}”.`
           : "No local tracks found in data.json.");
    renderList();
    return;
  }

  if (source === "itunes" && !term) {
    queue = [];
    els.listTitle.textContent = "iTunes Previews";
    els.listHint.textContent = "30 seconds each";
    setStatus("Search above to hear 30-second iTunes previews. For full-length songs, use the Full · Audius tab.");
    renderList();
    return;
  }

  const isSearch = Boolean(term);
  els.listTitle.textContent = source === "audius"
    ? (isSearch ? "Full Tracks" : "Trending on Audius")
    : "iTunes Previews";
  els.listHint.textContent = source === "audius" ? "full length" : "30 seconds each";
  setStatus(isSearch ? `Searching for “${term}”…` : "Loading trending full tracks…");
  queue = [];
  renderList();

  try {
    const tracks = source === "audius"
      ? await audiusTracks(isSearch ? "search" : "trending",
          isSearch ? { query: term, limit: String(SEARCH_LIMIT) } : { limit: String(SEARCH_LIMIT) })
      : await itunesTracks(term);
    if (myRequest !== requestId) return; // a newer view superseded this one

    if (!tracks.length && source === "audius" && isSearch) {
      // Legal full-track catalogue has no match: fall back to previews,
      // clearly labelled, instead of pretending they are full songs.
      const previews = await itunesTracks(term).catch(() => []);
      if (myRequest !== requestId) return;
      if (previews.length) {
        source = "itunes";
        els.sourceTabs.forEach((tab) =>
          tab.setAttribute("aria-selected", String(tab.dataset.source === "itunes")));
        els.brandSub.textContent = "30s previews · iTunes";
        queue = previews;
        els.listTitle.textContent = "iTunes Previews";
        els.listHint.textContent = "30 seconds each";
        setStatus(`No full track on Audius for “${term}” — showing 30-second iTunes previews instead.`);
        renderList();
        return;
      }
    }

    queue = tracks;
    setStatus(tracks.length ? "" :
      source === "audius"
        ? `No full tracks found for “${term}” on Audius.`
        : `No playable previews found for “${term}”. Try another song or artist.`);
    renderList();
  } catch {
    if (myRequest !== requestId) return;
    queue = [];
    setStatus(offlineMessage(), { error: true, retry: refreshView });
    renderList();
  }
}

function onSearchInput() {
  const term = els.searchInput.value.trim();
  els.searchClear.hidden = !term;
  clearTimeout(searchTimer);

  if (!term) {
    if (source !== "local") setSource("local");
    else refreshView();
    return;
  }
  // Searching means "find me a song": default to full-length Audius.
  const target = source === "local" ? "audius" : source;
  searchTimer = setTimeout(() => {
    if (target !== source) setSource(target);
    else refreshView();
  }, SEARCH_DEBOUNCE_MS);
}

/* -------------------------------------------------------- now playing UI */

function openNowPlaying() {
  els.playerCard.classList.add("open");
  document.body.style.overflow = "hidden";
}
function closeNowPlaying() {
  els.playerCard.classList.remove("open");
  document.body.style.overflow = "";
}

/* ------------------------------------------------------------------ init */

async function init() {
  const savedTheme = storage.get("mmp-theme");
  if (savedTheme) document.documentElement.dataset.theme = savedTheme;

  try {
    const response = await fetch("./data.json");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data) || !data.length) throw new Error("empty playlist");
    localTracks = data.map(toLocalTrack);
  } catch {
    // file:// or blocked fetch: fall back to the embedded playlist copy.
    localTracks = EMBEDDED_LOCAL_TRACKS.map(toLocalTrack);
  }

  queue = localTracks;
  els.listHint.textContent = `${queue.length} tracks · full`;
  if (queue.length) {
    loadTrack(queue[0]); // preload the first track, paused
    setStatus("");
  } else {
    setStatus("Could not load the local playlist. Search still works.", { error: true });
  }
  renderList();
  initMediaSessionHandlers();
}

/* ---------------------------------------------------------------- events */

els.playBtn.addEventListener("click", togglePlay);
els.miniPlayBtn.addEventListener("click", togglePlay);
els.nextBtn.addEventListener("click", () => stepTrack(1));
els.miniNextBtn.addEventListener("click", () => stepTrack(1));
els.prevBtn.addEventListener("click", () => {
  // Real-player behaviour: restart the song first, go back on second tap.
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  stepTrack(-1);
});
els.themeToggle.addEventListener("click", toggleTheme);
els.likeBtn.addEventListener("click", toggleLike);
els.shuffleBtn.addEventListener("click", () => {
  shuffle = !shuffle;
  els.shuffleBtn.setAttribute("aria-pressed", String(shuffle));
});
els.repeatBtn.addEventListener("click", () => {
  audio.loop = !audio.loop;
  els.repeatBtn.setAttribute("aria-pressed", String(audio.loop));
});

els.sourceTabs.forEach((tab) =>
  tab.addEventListener("click", () => setSource(tab.dataset.source)));

els.miniOpen.addEventListener("click", openNowPlaying);
els.npClose.addEventListener("click", closeNowPlaying);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeNowPlaying();
  if (event.code === "Space" && !/INPUT|BUTTON/.test(document.activeElement?.tagName || "")) {
    event.preventDefault();
    togglePlay();
  }
});

// Swipe down on the sheet header to dismiss (mobile gesture).
let swipeStartY = null;
els.playerCard.addEventListener("touchstart", (event) => {
  swipeStartY = els.playerCard.scrollTop === 0 ? event.touches[0].clientY : null;
}, { passive: true });
els.playerCard.addEventListener("touchend", (event) => {
  if (swipeStartY === null) return;
  if (event.changedTouches[0].clientY - swipeStartY > 90) closeNowPlaying();
  swipeStartY = null;
}, { passive: true });

els.navItems.forEach((item) => item.addEventListener("click", () => {
  if (item.dataset.nav === "local") { closeNowPlaying(); setSource("local"); }
  if (item.dataset.nav === "search") { closeNowPlaying(); setSource("audius", { focusSearch: true }); }
  if (item.dataset.nav === "playing") openNowPlaying();
}));

els.searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  clearTimeout(searchTimer);
  const term = els.searchInput.value.trim();
  if (term && source === "local") setSource("audius");
  else refreshView();
  els.searchInput.blur(); // drop the Android keyboard, show the results
});
els.searchInput.addEventListener("input", onSearchInput);
els.searchClear.addEventListener("click", () => {
  els.searchInput.value = "";
  onSearchInput();
  els.searchInput.focus();
});

// Seek: tap or drag with finger/mouse.
let seeking = false;
els.progress.addEventListener("pointerdown", (event) => {
  seeking = true;
  try { els.progress.setPointerCapture(event.pointerId); } catch { /* synthetic pointer */ }
  seekTo(event.clientX);
});
els.progress.addEventListener("pointermove", (event) => {
  if (seeking) seekTo(event.clientX);
});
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
  setStatus(`“${currentTrack.title}” could not be streamed. Try another track.`, { error: true });
});

init();
