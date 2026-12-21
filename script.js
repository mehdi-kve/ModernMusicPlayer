"use strict";

/**
 * Modern Music Player
 * - Local playlist loaded from data.json (full tracks from ./music)
 * - Song search via the public iTunes Search API (no key needed);
 *   results play their 30-second previewUrl stream.
 */

const ITUNES_SEARCH_URL = "https://itunes.apple.com/search";
const SEARCH_LIMIT = 25;
const SEARCH_DEBOUNCE_MS = 450;

const els = {
  list: document.getElementById("trackList"),
  listTitle: document.getElementById("listTitle"),
  listHint: document.getElementById("listHint"),
  listStatus: document.getElementById("listStatus"),
  searchForm: document.getElementById("searchForm"),
  searchInput: document.getElementById("searchInput"),
  searchClear: document.getElementById("searchClear"),
  playerCard: document.querySelector(".player-card"),
  cover: document.getElementById("cover"),
  trackName: document.getElementById("trackName"),
  artistName: document.getElementById("artistName"),
  sourceBadge: document.getElementById("sourceBadge"),
  progress: document.getElementById("progress"),
  progressFill: document.getElementById("progressFill"),
  progressThumb: document.getElementById("progressThumb"),
  currentTime: document.getElementById("currentTime"),
  totalTime: document.getElementById("totalTime"),
  playBtn: document.getElementById("playBtn"),
  prevBtn: document.getElementById("prevBtn"),
  nextBtn: document.getElementById("nextBtn"),
  repeatBtn: document.getElementById("repeatBtn"),
  likeBtn: document.getElementById("likeBtn"),
  themeToggle: document.getElementById("themeToggle"),
};

const audio = new Audio();
audio.preload = "metadata";

/** @type {{title:string, artist:string, cover:string, src:string, duration:string, preview:boolean}[]} */
let localTracks = [];
let queue = [];        // tracks currently shown in the list
let currentIndex = -1; // index into queue of the loaded track
let isPlaying = false;
let searchTimer = null;
let searchRequestId = 0; // guards against out-of-order search responses

/* ---------------------------------------------------------------- helpers */

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function setStatus(message, isError = false) {
  els.listStatus.textContent = message;
  els.listStatus.classList.toggle("error", isError);
  els.listStatus.hidden = !message;
}

/* ------------------------------------------------------------ track list */

function renderList() {
  els.list.replaceChildren();

  queue.forEach((track, index) => {
    const item = document.createElement("li");
    const row = document.createElement("button");
    row.type = "button";
    row.className = "track";
    row.dataset.index = index;
    if (index === currentIndex) row.classList.add("active");
    if (index === currentIndex && isPlaying) row.classList.add("playing");
    row.setAttribute("aria-label", `Play ${track.title} by ${track.artist}`);

    const cover = document.createElement("img");
    cover.className = "track-cover";
    cover.src = track.cover;
    cover.alt = "";
    cover.loading = "lazy";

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

    const duration = document.createElement("span");
    duration.className = "track-duration";
    duration.textContent = track.duration;

    row.append(cover, meta, eq, duration);
    row.addEventListener("click", () => playTrack(index));
    item.append(row);
    els.list.append(item);
  });
}

function refreshListState() {
  els.list.querySelectorAll(".track").forEach((row) => {
    const index = Number(row.dataset.index);
    row.classList.toggle("active", index === currentIndex);
    row.classList.toggle("playing", index === currentIndex && isPlaying);
  });
}

/* ---------------------------------------------------------------- player */

function loadTrack(index) {
  const track = queue[index];
  if (!track) return;
  currentIndex = index;
  audio.src = track.src;

  els.cover.src = track.cover;
  els.cover.alt = `${track.title} cover`;
  els.trackName.textContent = track.title;
  els.artistName.textContent = track.artist;
  els.sourceBadge.hidden = !track.preview;
  els.currentTime.textContent = "0:00";
  els.totalTime.textContent = track.duration || "0:00";
  setProgress(0);
  setLiked(false);
  refreshListState();
}

async function playTrack(index) {
  if (index === currentIndex && audio.src) {
    togglePlay();
    return;
  }
  loadTrack(index);
  await startPlayback();
}

async function startPlayback() {
  try {
    await audio.play();
  } catch {
    // Autoplay rejection or a dead stream: stay paused, don't crash the UI.
    setPlaying(false);
  }
}

function setPlaying(playing) {
  isPlaying = playing;
  els.playerCard.classList.toggle("is-playing", playing);
  els.playBtn.setAttribute("aria-label", playing ? "Pause" : "Play");
  refreshListState();
}

function togglePlay() {
  if (currentIndex < 0 && queue.length) {
    playTrack(0);
    return;
  }
  if (audio.paused) startPlayback();
  else audio.pause();
}

/** Move within the current queue, wrapping around at both ends. */
function stepTrack(offset) {
  if (!queue.length) return;
  const next = (currentIndex + offset + queue.length) % queue.length;
  playTrack(next);
}

function setProgress(percent) {
  const clamped = Math.min(100, Math.max(0, percent));
  els.progressFill.style.width = `${clamped}%`;
  els.progressThumb.style.left = `${clamped}%`;
  els.progress.setAttribute("aria-valuenow", String(Math.round(clamped)));
}

function seekTo(clientX) {
  if (!Number.isFinite(audio.duration) || audio.duration === 0) return;
  const rect = els.progress.getBoundingClientRect();
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  audio.currentTime = ratio * audio.duration;
  setProgress(ratio * 100);
}

/* ------------------------------------------------------------- like/theme */

function setLiked(liked) {
  els.likeBtn.setAttribute("aria-pressed", String(liked));
}

function toggleTheme() {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
}

/* ----------------------------------------------------------------- search */

function showLocalPlaylist() {
  queue = localTracks;
  currentIndex = queue.findIndex((t) => t.src === audio.dataset.src);
  els.listTitle.textContent = "My Playlist";
  els.listHint.textContent = `${queue.length} tracks`;
  setStatus(queue.length ? "" : "No local tracks found in data.json.", !queue.length);
  renderList();
}

async function searchItunes(term) {
  const requestId = ++searchRequestId;
  els.listTitle.textContent = "Search Results";
  els.listHint.textContent = "iTunes previews";
  setStatus(`Searching for “${term}”…`);
  queue = [];
  renderList();

  const params = new URLSearchParams({
    term,
    media: "music",
    entity: "song",
    limit: String(SEARCH_LIMIT),
  });

  let data;
  try {
    const response = await fetch(`${ITUNES_SEARCH_URL}?${params}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    data = await response.json();
  } catch {
    if (requestId !== searchRequestId) return;
    setStatus(
      navigator.onLine
        ? "Search failed — the music service did not respond. Check your connection and try again."
        : "You appear to be offline. Reconnect to search, or clear the search to use your local playlist.",
      true
    );
    return;
  }
  if (requestId !== searchRequestId) return; // a newer search superseded this one

  queue = (data.results || [])
    .filter((r) => r.previewUrl)
    .map((r) => ({
      title: r.trackName || "Unknown title",
      artist: r.artistName || "Unknown artist",
      // Ask Apple for a larger cover than the default 100px thumbnail.
      cover: (r.artworkUrl100 || "").replace("100x100", "600x600"),
      src: r.previewUrl,
      duration: "0:30",
      preview: true,
    }));

  if (!queue.length) {
    setStatus(`No playable previews found for “${term}”. Try another song or artist.`);
  } else {
    setStatus("");
  }
  currentIndex = -1;
  renderList();
}

function onSearchInput() {
  const term = els.searchInput.value.trim();
  els.searchClear.hidden = !term;
  clearTimeout(searchTimer);

  if (!term) {
    searchRequestId++; // cancel any in-flight search
    showLocalPlaylist();
    return;
  }
  searchTimer = setTimeout(() => searchItunes(term), SEARCH_DEBOUNCE_MS);
}

/* ------------------------------------------------------------------ init */

async function init() {
  try {
    const response = await fetch("./data.json");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    localTracks = data.map((t) => ({
      title: t.track,
      artist: t.artist,
      cover: t.cover,
      src: t.src,
      duration: t.duration,
      preview: false,
    }));
  } catch {
    localTracks = [];
    setStatus("Could not load the local playlist (data.json). Search still works.", true);
  }

  queue = localTracks;
  els.listHint.textContent = `${queue.length} tracks`;
  if (queue.length) {
    loadTrack(0); // preload the first track, paused — same as the original
    setStatus("");
  }
  renderList();
}

/* ---------------------------------------------------------------- events */

els.playBtn.addEventListener("click", togglePlay);
els.nextBtn.addEventListener("click", () => stepTrack(1));
els.prevBtn.addEventListener("click", () => stepTrack(-1));
els.themeToggle.addEventListener("click", toggleTheme);
els.likeBtn.addEventListener("click", () =>
  setLiked(els.likeBtn.getAttribute("aria-pressed") !== "true")
);
els.repeatBtn.addEventListener("click", () => {
  audio.loop = !audio.loop;
  els.repeatBtn.setAttribute("aria-pressed", String(audio.loop));
});

els.searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  clearTimeout(searchTimer);
  const term = els.searchInput.value.trim();
  if (term) searchItunes(term);
});
els.searchInput.addEventListener("input", onSearchInput);
els.searchClear.addEventListener("click", () => {
  els.searchInput.value = "";
  onSearchInput();
  els.searchInput.focus();
});

els.progress.addEventListener("pointerdown", (event) => seekTo(event.clientX));
els.progress.addEventListener("keydown", (event) => {
  if (!Number.isFinite(audio.duration)) return;
  if (event.key === "ArrowRight") audio.currentTime = Math.min(audio.duration, audio.currentTime + 5);
  if (event.key === "ArrowLeft") audio.currentTime = Math.max(0, audio.currentTime - 5);
});

audio.addEventListener("play", () => {
  audio.dataset.src = queue[currentIndex]?.src || "";
  setPlaying(true);
});
audio.addEventListener("pause", () => setPlaying(false));
audio.addEventListener("ended", () => stepTrack(1));
audio.addEventListener("loadedmetadata", () => {
  els.totalTime.textContent = formatTime(audio.duration);
});
audio.addEventListener("timeupdate", () => {
  els.currentTime.textContent = formatTime(audio.currentTime);
  if (audio.duration) setProgress((audio.currentTime / audio.duration) * 100);
});
audio.addEventListener("error", () => {
  if (audio.src) setStatus("This track could not be played. Try another one.", true);
});

init();
