export type Source = "local" | "file" | "audius" | "itunes";

export interface Track {
  id: string;
  title: string;
  artist: string;
  artistId?: string | null;
  album?: string | null;
  albumId?: string | null;
  cover: string;
  coverSmall?: string;
  src: string;
  duration: string;
  source: Source;
  fileId?: string;
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  artistId?: string | null;
  cover: string;
  coverSmall?: string;
  year?: string | null;
  trackCount?: number | null;
}

export interface Playlist {
  id: string;
  name: string;
  tracks: Track[];
  createdAt: number;
}

export interface Profile {
  name: string;
  avatar: string; // emoji or data URL
}

export const FALLBACK_COVER = "./img/toonel2.jpg";
const AUDIUS_APP_NAME = "ModernMusicPlayer";
const AUDIUS_FALLBACK_HOST = "https://discoveryprovider.audius.co";
const FETCH_TIMEOUT_MS = 9000;

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export const storage = {
  get(key: string): string | null {
    try { return window.localStorage.getItem(key); } catch { return null; }
  },
  set(key: string, value: string) {
    try { window.localStorage.setItem(key, value); } catch { /* ignore */ }
  },
};

export function loadJson<T>(key: string, fallback: T): T {
  try {
    const parsed = JSON.parse(storage.get(key) || "null");
    return (parsed ?? fallback) as T;
  } catch { return fallback; }
}
export function saveJson(key: string, value: unknown) {
  storage.set(key, JSON.stringify(value));
}

const EMBEDDED_LOCAL = [
  { track: "Ghale", artist: "Mehrad Hidden", duration: "5:39", src: "./music/01Ghale.mp3", cover: "./img/toonel2.jpg" },
  { track: "Kaj", artist: "Mehrad Hidden", duration: "3:53", src: "./music/02Kaj.mp3", cover: "./img/zoozanaghe.jpg" },
  { track: "Farmoon", artist: "Mehrad Hidden", duration: "7:49", src: "./music/03Farmoon.mp3", cover: "./img/toonel.jpg" },
  { track: "Raftam Too Delesh", artist: "Mehrad Hidden", duration: "3:36", src: "./music/04Raftam Too Delesh.mp3", cover: "./img/zoozanaghe.jpg" },
  { track: "Kafi Nist", artist: "Mehrad Hidden", duration: "3:34", src: "./music/05Kaafi Nist.mp3", cover: "./img/bozorg.jpg" },
  { track: "Sabok", artist: "Mehrad Hidden", duration: "5:00", src: "./music/06Sabok.mp3", cover: "./img/toonel2.jpg" },
  { track: "Yeki Dige", artist: "Mehrad Hidden", duration: "4:32", src: "./music/07Yeki Dige.mp3", cover: "./img/bozorg.jpg" },
];

export function toLocalTrack(t: (typeof EMBEDDED_LOCAL)[number]): Track {
  return {
    id: `local:${t.src}`, title: t.track, artist: t.artist, artistId: null,
    album: "My Playlist", albumId: null, cover: t.cover, src: t.src,
    duration: t.duration, source: "local",
  };
}

export async function loadLocalTracks(): Promise<Track[]> {
  try {
    const res = await fetch("./data.json");
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    if (!Array.isArray(data) || !data.length) throw new Error("empty");
    return data.map(toLocalTrack);
  } catch {
    return EMBEDDED_LOCAL.map(toLocalTrack);
  }
}

/* In-memory response cache + in-flight dedupe: repeat searches, home
   revisits and artist/album back-navigation stop re-hitting slow APIs. */
const jsonCache = new Map<string, { at: number; data: any }>();
const jsonInflight = new Map<string, Promise<any>>();
const JSON_CACHE_TTL_MS = 5 * 60 * 1000;

async function fetchJson(url: string): Promise<any> {
  const hit = jsonCache.get(url);
  if (hit && Date.now() - hit.at < JSON_CACHE_TTL_MS) return hit.data;
  const pending = jsonInflight.get(url);
  if (pending) return pending;
  const request = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      jsonCache.set(url, { at: Date.now(), data });
      return data;
    } finally { clearTimeout(timer); jsonInflight.delete(url); }
  })();
  jsonInflight.set(url, request);
  return request;
}

/* ------------------------------------------------------------------ Audius */
let audiusHostPromise: Promise<string> | null = null;
function audiusHost(): Promise<string> {
  if (!audiusHostPromise) {
    let cached: string | null = null;
    try { cached = window.sessionStorage.getItem("mmp-audius-host"); } catch { /* ignore */ }
    audiusHostPromise = cached
      ? Promise.resolve(cached)
      : fetchJson("https://api.audius.co")
          .then((d) => {
            const host = (Array.isArray(d.data) && d.data[0]) || AUDIUS_FALLBACK_HOST;
            try { window.sessionStorage.setItem("mmp-audius-host", host); } catch { /* ignore */ }
            return host;
          })
          .catch(() => AUDIUS_FALLBACK_HOST);
  }
  return audiusHostPromise;
}

export function audiusTrack(t: any, host: string): Track {
  return {
    id: `audius:${t.id}`,
    title: t.title || "Unknown title",
    artist: t.user?.name || "Unknown artist",
    artistId: t.user?.id ? `audius-user:${t.user.id}` : null,
    album: null, albumId: null,
    cover: t.artwork?.["480x480"] || t.artwork?.["150x150"] || FALLBACK_COVER,
    coverSmall: t.artwork?.["150x150"] || t.artwork?.["480x480"] || FALLBACK_COVER,
    src: `${host}/v1/tracks/${t.id}/stream?app_name=${AUDIUS_APP_NAME}`,
    duration: Number.isFinite(t.duration) && t.duration > 0 ? formatTime(t.duration) : "--:--",
    source: "audius",
  };
}

export async function audiusTracks(path: string, params: Record<string, string>): Promise<Track[]> {
  const host = await audiusHost();
  const q = new URLSearchParams({ ...params, app_name: AUDIUS_APP_NAME });
  const data = await fetchJson(`${host}/v1/tracks/${path}?${q}`);
  return (data.data || [])
    .filter((t: any) => t.is_streamable !== false && t.id)
    .map((t: any) => audiusTrack(t, host));
}

export async function audiusUserTracks(userId: string): Promise<Track[]> {
  const host = await audiusHost();
  const q = new URLSearchParams({ limit: "50", app_name: AUDIUS_APP_NAME });
  const data = await fetchJson(`${host}/v1/users/${userId}/tracks?${q}`);
  return (data.data || [])
    .filter((t: any) => t.is_streamable !== false && t.id)
    .map((t: any) => audiusTrack(t, host));
}

/* ------------------------------------------------------------------ iTunes */
export function itunesTrack(r: any): Track {
  return {
    id: `itunes:${r.trackId}`,
    title: r.trackName || "Unknown title",
    artist: r.artistName || "Unknown artist",
    artistId: r.artistId ? `itunes-artist:${r.artistId}` : null,
    album: r.collectionName || null,
    albumId: r.collectionId ? `itunes-album:${r.collectionId}` : null,
    cover: (r.artworkUrl100 || "").replace("100x100", "400x400") || FALLBACK_COVER,
    coverSmall: r.artworkUrl100 || FALLBACK_COVER,
    src: r.previewUrl,
    duration: "0:30",
    source: "itunes",
  };
}

export function itunesAlbum(r: any): Album {
  return {
    id: `itunes-album:${r.collectionId}`,
    title: r.collectionName || "Unknown album",
    artist: r.artistName || "Unknown artist",
    artistId: r.artistId ? `itunes-artist:${r.artistId}` : null,
    cover: (r.artworkUrl100 || "").replace("100x100", "400x400") || FALLBACK_COVER,
    coverSmall: (r.artworkUrl100 || "").replace("100x100", "200x200") || FALLBACK_COVER,
    year: r.releaseDate ? String(r.releaseDate).slice(0, 4) : null,
    trackCount: r.trackCount || null,
  };
}

export async function itunesSearch(term: string, entity: string, limit = 25): Promise<any[]> {
  const q = new URLSearchParams({ term, media: "music", entity, limit: String(limit) });
  const data = await fetchJson(`https://itunes.apple.com/search?${q}`);
  return data.results || [];
}

export async function itunesLookup(id: string, entity: string, limit = 100): Promise<any[]> {
  const q = new URLSearchParams({ id, entity, limit: String(limit) });
  const data = await fetchJson(`https://itunes.apple.com/lookup?${q}`);
  return data.results || [];
}

/* Persian names return zero iTunes results (Iranian artists are registered
   in Latin script), so map famous names first. */
const PERSIAN_ARTIST_ALIASES: Record<string, string> = {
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

export function normalizeSearchTerm(term: string): string {
  let out = term.trim();
  for (const [fa, latin] of Object.entries(PERSIAN_ARTIST_ALIASES)) {
    if (out.includes(fa)) out = out.split(fa).join(latin);
  }
  return out;
}

export function offlineMessage(): string {
  return navigator.onLine
    ? "The music service did not respond. Check your connection and try again."
    : "You appear to be offline. Your library and local tracks still work.";
}

/* ------------------------------------------------------- device files (IDB) */
const IDB_NAME = "modern-music-player";
const IDB_STORE = "files";

function idbOpen(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) { reject(new Error("no indexedDB")); return; }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export interface FileRecord { id: string; name: string; blob: Blob; addedAt: number }

export async function idbAll(): Promise<FileRecord[]> {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const req = db.transaction(IDB_STORE, "readonly").objectStore(IDB_STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function idbPut(record: FileRecord): Promise<void> {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function idbDelete(id: string): Promise<void> {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function fileRecordToTrack(record: FileRecord): Track {
  const title = record.name.replace(/\.[^.]+$/, "");
  return {
    id: `file:${record.id}`, fileId: record.id, title,
    artist: "Your file", artistId: null, album: "My Files", albumId: null,
    cover: FALLBACK_COVER, src: URL.createObjectURL(record.blob),
    duration: "--:--", source: "file",
  };
}
