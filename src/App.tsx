import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft, Download, FolderOpen, Heart, Home, Library, Moon, Music2,
  Pencil, Play, Plus, Search, Shuffle, Sun, Trash2, User, X,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Cover, MiniPlayer, NowPlaying, TrackRow, TrackSkeletonRows, type PlayerState } from "@/components/player";
import {
  FALLBACK_COVER, audiusTracks, audiusUserTracks, fileRecordToTrack, formatTime,
  idbAll, idbDelete, idbPut, itunesAlbum, itunesLookup, itunesSearch, itunesTrack,
  loadJson, loadLocalTracks, normalizeSearchTerm, offlineMessage, saveJson, storage,
  type Album, type Playlist, type Profile, type Track,
} from "@/lib/core";
import { cn } from "@/lib/utils";

type Route =
  | { kind: "home" }
  | { kind: "search" }
  | { kind: "library" }
  | { kind: "profile" }
  | { kind: "liked" }
  | { kind: "local" }
  | { kind: "files" }
  | { kind: "playlist"; id: string }
  | { kind: "album"; album: Album }
  | { kind: "artist"; artistId: string; name: string; cover?: string };

const DETAIL_KINDS = ["liked", "local", "files", "playlist", "album", "artist"];
const HOME_ALBUM_TERMS = ["Mehrad Hidden", "Mohsen Yeganeh", "Shadmehr Aghili"];
const AVATAR_CHOICES = ["🎧", "🎵", "🔥", "🌙", "⚡", "🦉", "🐙", "👑"];

interface ArtistResult { id: string; name: string; genre: string; cover?: string }
interface SearchResults {
  songs: Track[]; albums: Album[]; artists: ArtistResult[]; full: Track[];
}

export default function App() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  if (!audioRef.current) {
    audioRef.current = new Audio();
    audioRef.current.preload = "none";
  }
  const audio = audioRef.current;

  const [route, setRoute] = useState<Route>({ kind: "home" });
  const [history, setHistory] = useState<Route[]>([]);
  const [theme, setTheme] = useState(() => storage.get("mmp-theme") || "dark");
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const toast = useCallback((message: string) => {
    setToastMsg(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 2600);
  }, []);

  /* ------------------------------------------------------------ library */
  const [localTracks, setLocalTracks] = useState<Track[]>([]);
  const [fileTracks, setFileTracks] = useState<Track[]>([]);
  const [likedTracks, setLikedTracks] = useState<Track[]>(() => loadJson("mmp-liked", []));
  const [playlists, setPlaylists] = useState<Playlist[]>(() => loadJson("mmp-playlists", []));
  const [savedAlbums, setSavedAlbums] = useState<Album[]>(() => loadJson("mmp-albums", []));
  const [profile, setProfile] = useState<Profile>(() =>
    loadJson("mmp-profile", { name: "Edward", avatar: "🎧" }));

  useEffect(() => { saveJson("mmp-liked", likedTracks); }, [likedTracks]);
  useEffect(() => { saveJson("mmp-playlists", playlists); }, [playlists]);
  useEffect(() => { saveJson("mmp-albums", savedAlbums); }, [savedAlbums]);
  useEffect(() => { saveJson("mmp-profile", profile); }, [profile]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    storage.set("mmp-theme", theme);
    document.querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", theme === "dark" ? "#0b0714" : "#efeafd");
  }, [theme]);

  const isLiked = useCallback(
    (track: Track | null) => Boolean(track && likedTracks.some((t) => t.id === track.id)),
    [likedTracks]
  );

  /* ------------------------------------------------------------- player */
  const [current, setCurrent] = useState<Track | null>(null);
  const [queue, setQueue] = useState<Track[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentTime, setCurrentTime] = useState("0:00");
  const [totalTime, setTotalTime] = useState("0:00");
  const [npOpen, setNpOpen] = useState(false);
  const stateRef = useRef({ current, queue, shuffle });
  stateRef.current = { current, queue, shuffle };

  const loadTrack = useCallback((track: Track) => {
    setCurrent(track);
    audio.preload = "auto";
    audio.src = track.src;
    setProgress(0);
    setCurrentTime("0:00");
    setTotalTime(track.duration || "0:00");
    if ("mediaSession" in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title, artist: track.artist, album: track.album || "",
          artwork: track.cover ? [{ src: track.cover, sizes: "512x512", type: "image/jpeg" }] : [],
        });
      } catch { /* unsupported */ }
    }
  }, [audio]);

  const startPlayback = useCallback(async () => {
    setIsBuffering(true);
    try { await audio.play(); }
    catch { setIsBuffering(false); setIsPlaying(false); }
  }, [audio]);

  const togglePlay = useCallback(() => {
    const cur = stateRef.current.current;
    if (!cur) return;
    if (!audio.src) { loadTrack(cur); void startPlayback(); return; }
    if (audio.paused) void startPlayback();
    else audio.pause();
  }, [audio, loadTrack, startPlayback]);

  const playFromList = useCallback((tracks: Track[], index: number) => {
    let track = tracks[index];
    if (!track) return;
    if (track.source === "file" && !track.src) {
      const live = fileTracks.find((t) => t.id === track.id);
      if (!live) { toast("That file is no longer on this device"); return; }
      track = live;
      tracks = tracks.map((t) => (t.id === track.id ? live : t));
    }
    setQueue(tracks);
    if (stateRef.current.current?.id === track.id && audio.src) { togglePlay(); return; }
    loadTrack(track);
    void startPlayback();
  }, [audio, fileTracks, loadTrack, startPlayback, toast, togglePlay]);

  const stepTrack = useCallback((offset: number) => {
    const { current: cur, queue: q, shuffle: sh } = stateRef.current;
    if (!q.length) return;
    const i = cur ? q.findIndex((t) => t.id === cur.id) : -1;
    let next: number;
    if (sh && q.length > 1) {
      do { next = Math.floor(Math.random() * q.length); } while (next === i);
    } else {
      next = (i + offset + q.length) % q.length;
    }
    playFromList(q, next);
  }, [playFromList]);

  useEffect(() => {
    const onPlay = () => { setIsBuffering(false); setIsPlaying(true); };
    const onPause = () => { setIsBuffering(false); setIsPlaying(false); };
    const onWaiting = () => setIsBuffering(true);
    const onPlaying = () => setIsBuffering(false);
    const onEnded = () => { if (!audio.loop) stepTrack(1); };
    const onMeta = () => setTotalTime(formatTime(audio.duration));
    let lastUi = 0; let lastPos = 0;
    const onTime = () => {
      const now = performance.now();
      if (now - lastUi < 500) return; // timeupdate fires ~4x/s; rerendering the whole app each time janks Android
      lastUi = now;
      setCurrentTime(formatTime(audio.currentTime));
      if (audio.duration) setProgress((audio.currentTime / audio.duration) * 100);
      if (now - lastPos < 5000) return;
      lastPos = now;
      if ("mediaSession" in navigator && navigator.mediaSession.setPositionState &&
          Number.isFinite(audio.duration) && audio.duration > 0) {
        try {
          navigator.mediaSession.setPositionState({
            duration: audio.duration, playbackRate: audio.playbackRate,
            position: Math.min(audio.currentTime, audio.duration),
          });
        } catch { /* unsupported */ }
      }
    };
    const onError = () => {
      const cur = stateRef.current.current;
      if (!audio.src || !cur) return;
      // Audius discovery hosts rotate; retry the stream once via the
      // stable fallback host before giving up.
      if (cur.source === "audius" && !audio.src.includes("discoveryprovider.audius.co")) {
        const id = cur.id.replace("audius:", "");
        audio.src = `https://discoveryprovider.audius.co/v1/tracks/${id}/stream?app_name=ModernMusicPlayer`;
        void startPlayback();
        return;
      }
      setIsBuffering(false); setIsPlaying(false);
      toast(`“${cur.title}” could not be streamed`);
    };
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("waiting", onWaiting);
    audio.addEventListener("playing", onPlaying);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("error", onError);
    if ("mediaSession" in navigator) {
      const set = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
        try { navigator.mediaSession.setActionHandler(action, handler); } catch { /* unsupported */ }
      };
      set("play", () => void startPlayback());
      set("pause", () => audio.pause());
      set("nexttrack", () => stepTrack(1));
      set("previoustrack", () => stepTrack(-1));
      set("seekto", (d) => { if (d.seekTime != null) audio.currentTime = d.seekTime; });
    }
    return () => {
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("waiting", onWaiting);
      audio.removeEventListener("playing", onPlaying);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("error", onError);
    };
  }, [audio, startPlayback, stepTrack, toast]);

  useEffect(() => {
    if ("mediaSession" in navigator) {
      navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
    }
  }, [isPlaying]);

  const preloadRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (!isPlaying || !current || queue.length < 2) return;
    const conn = (navigator as any).connection;
    if (conn?.saveData || /2g/.test(conn?.effectiveType || "")) return;
    const i = queue.findIndex((t) => t.id === current.id);
    const next = queue[(i + 1) % queue.length];
    if (!next || next.id === current.id || !next.src) return;
    const t = window.setTimeout(() => {
      if (!preloadRef.current) { preloadRef.current = new Audio(); preloadRef.current.preload = "metadata"; }
      if (preloadRef.current.src !== next.src) preloadRef.current.src = next.src;
      if (next.cover) { const img = new Image(); img.referrerPolicy = "no-referrer"; img.src = next.cover; }
    }, 4000); // let the current track buffer first
    return () => window.clearTimeout(t);
  }, [isPlaying, current, queue]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setNpOpen(false); setSheet(null); }
      if (e.code === "Space" && !/INPUT|BUTTON|TEXTAREA/.test((document.activeElement as HTMLElement)?.tagName || "")) {
        e.preventDefault();
        togglePlay();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [togglePlay]);

  /* --------------------------------------------------------------- init */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const tracks = await loadLocalTracks();
      if (cancelled) return;
      setLocalTracks(tracks);
      // Migrate old likes (a set of src strings) into liked track objects.
      const oldLikes = loadJson<string[] | null>("mmp-likes", null);
      if (Array.isArray(oldLikes) && oldLikes.length) {
        setLikedTracks((prev) => prev.length ? prev : tracks.filter((t) => oldLikes.includes(t.src)));
      }
      setQueue(tracks);
      if (tracks.length) { setCurrent(tracks[0]); setTotalTime(tracks[0].duration || "0:00"); }
    })();
    (async () => {
      try {
        const records = await idbAll();
        if (!cancelled) setFileTracks(records.map(fileRecordToTrack));
      } catch { /* IndexedDB unavailable */ }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------------------------------------------------------- navigation */
  const navigate = useCallback((next: Route) => {
    setRoute((prev) => {
      if (DETAIL_KINDS.includes(next.kind) && DETAIL_KINDS.includes(prev.kind)) {
        setHistory((h) => [...h, prev]);
      } else if (!DETAIL_KINDS.includes(next.kind)) {
        setHistory([]);
      }
      return next;
    });
    setNpOpen(false);
  }, []);

  const goBack = useCallback(() => {
    setHistory((h) => {
      const prev = h[h.length - 1];
      setRoute(prev || { kind: "home" });
      return h.slice(0, -1);
    });
  }, []);

  /* ---------------------------------------------------------------- home */
  const [homeAlbums, setHomeAlbums] = useState<Album[] | null>(() => loadJson<Album[] | null>("mmp-home-albums", null));
  const [trending, setTrending] = useState<Track[] | null>(() => loadJson<Track[] | null>("mmp-home-trending", null));
  const [homeError, setHomeError] = useState<string | null>(null);
  const homeLoadedRef = useRef(false);

  const loadHome = useCallback(async (force = false) => {
    if (homeLoadedRef.current && !force) return;
    homeLoadedRef.current = true;
    setHomeError(null);
    // Albums and Trending in parallel — Trending never waits on the catalogue.
    const loadAlbums = (async () => {
      try {
        const perTerm = await Promise.all(
          HOME_ALBUM_TERMS.map((term) => itunesSearch(term, "album", 6).catch(() => []))
        );
        const seen = new Set<string>();
        const albums = perTerm.flat().map(itunesAlbum).filter((a) => {
          if (seen.has(a.id)) return false;
          seen.add(a.id); return true;
        }).slice(0, 14);
        setHomeAlbums(albums); saveJson("mmp-home-albums", albums);
      } catch { setHomeAlbums([]); }
    })();
    const loadTrending = (async () => {
      try {
        const fresh = await audiusTracks("trending", { limit: "15" });
        setTrending(fresh); saveJson("mmp-home-trending", fresh);
      } catch {
        homeLoadedRef.current = false;
        setTrending((prev) => prev ?? []);
        setHomeError(offlineMessage());
      }
    })();
    await Promise.allSettled([loadAlbums, loadTrending]);
  }, []);

  useEffect(() => { if (route.kind === "home") void loadHome(); }, [route.kind, loadHome]);

  /* -------------------------------------------------------------- search */
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "songs" | "albums" | "artists">("all");
  const [results, setResults] = useState<SearchResults | null>(null);
  const [searchStatus, setSearchStatus] = useState(
    "Search the full catalogue — songs, albums and artists, including Iranian music. Catalogue songs play as 30-second previews; full tracks are marked FULL."
  );
  const searchSeq = useRef(0);

  const runSearch = useCallback(async (raw: string, activeFilter: typeof filter) => {
    const term = normalizeSearchTerm(raw);
    const seq = ++searchSeq.current;
    if (!term) {
      setResults(null);
      setSearchStatus("Search the full catalogue — songs, albums and artists, including Iranian music. Catalogue songs play as 30-second previews; full tracks are marked FULL.");
      return;
    }
    setSearchStatus(`Searching for “${raw.trim()}”…`);
    setResults(null);
    const wantSongs = activeFilter === "all" || activeFilter === "songs";
    const wantAlbums = activeFilter === "all" || activeFilter === "albums";
    const wantArtists = activeFilter === "all" || activeFilter === "artists";
    const [songRes, albumRes, artistRes, fullRes] = await Promise.allSettled([
      wantSongs ? itunesSearch(term, "song") : Promise.resolve([]),
      wantAlbums ? itunesSearch(term, "album", 14) : Promise.resolve([]),
      wantArtists ? itunesSearch(term, "musicArtist", 10) : Promise.resolve([]),
      wantSongs ? audiusTracks("search", { query: term, limit: "15" }) : Promise.resolve([]),
    ]);
    if (seq !== searchSeq.current) return;
    const songs = songRes.status === "fulfilled"
      ? songRes.value.filter((r: any) => r.previewUrl).map(itunesTrack) : [];
    const albums = albumRes.status === "fulfilled" ? albumRes.value.map(itunesAlbum) : [];
    const artists: ArtistResult[] = artistRes.status === "fulfilled"
      ? artistRes.value.filter((r: any) => r.artistId).map((r: any) => ({
          id: `itunes-artist:${r.artistId}`, name: r.artistName,
          genre: r.primaryGenreName || "Artist",
          cover: albums.find((a) => a.artistId === `itunes-artist:${r.artistId}`)?.cover
            || songs.find((s) => s.artistId === `itunes-artist:${r.artistId}`)?.cover,
        })) : [];
    const full = fullRes.status === "fulfilled" ? fullRes.value : [];
    const anyFailed = [songRes, albumRes, artistRes].some((r) => r.status === "rejected");
    if (!songs.length && !albums.length && !artists.length && !full.length) {
      setResults(null);
      setSearchStatus(anyFailed ? offlineMessage() : `Nothing found for “${raw.trim()}”. Try another song, album or artist.`);
      return;
    }
    setSearchStatus("");
    setResults({ songs, albums, artists, full });
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void runSearch(query, filter), 300);
    return () => window.clearTimeout(timer);
  }, [query, filter, runSearch]);

  const onQueryChange = (value: string) => {
    setQuery(value);
    if (value.trim() && route.kind !== "search") navigate({ kind: "search" });
  };

  /* ------------------------------------------------------- detail loading */
  const [detailTracks, setDetailTracks] = useState<Track[] | null>(null);
  const [detailAlbums, setDetailAlbums] = useState<Album[]>([]);
  const [detailStatus, setDetailStatus] = useState("");
  const detailSeq = useRef(0);

  useEffect(() => {
    if (route.kind !== "album" && route.kind !== "artist") return;
    const seq = ++detailSeq.current;
    setDetailTracks(null);
    setDetailAlbums([]);
    setDetailStatus(route.kind === "album" ? "Loading album tracks…" : "Loading artist…");
    (async () => {
      try {
        if (route.kind === "album") {
          const numericId = route.album.id.replace("itunes-album:", "");
          const res = await itunesLookup(numericId, "song");
          if (seq !== detailSeq.current) return;
          const tracks = res.filter((r: any) => r.wrapperType === "track" && r.previewUrl).map(itunesTrack);
          setDetailTracks(tracks);
          setDetailStatus(tracks.length ? "" : "No playable previews on this album.");
        } else if (route.artistId.startsWith("audius-user:")) {
          const tracks = await audiusUserTracks(route.artistId.replace("audius-user:", ""));
          if (seq !== detailSeq.current) return;
          setDetailTracks(tracks);
          setDetailStatus(tracks.length ? "" : "No full tracks from this artist yet.");
        } else {
          const numericId = route.artistId.replace("itunes-artist:", "");
          const [songRes, albumRes] = await Promise.all([
            itunesLookup(numericId, "song", 50),
            itunesLookup(numericId, "album", 50),
          ]);
          if (seq !== detailSeq.current) return;
          const tracks = songRes.filter((r: any) => r.wrapperType === "track" && r.previewUrl).map(itunesTrack);
          const albums = albumRes.filter((r: any) => r.wrapperType === "collection").map(itunesAlbum);
          setDetailTracks(tracks);
          setDetailAlbums(albums);
          setDetailStatus(tracks.length || albums.length ? "" : "Nothing found for this artist in the catalogue.");
        }
      } catch {
        if (seq !== detailSeq.current) return;
        setDetailTracks([]);
        setDetailStatus(offlineMessage());
      }
    })();
  }, [route]);

  /* -------------------------------------------------------------- actions */
  const toggleLike = useCallback((track: Track | null) => {
    if (!track) return;
    setLikedTracks((prev) => {
      if (prev.some((t) => t.id === track.id)) {
        toast("Removed from Liked Songs");
        return prev.filter((t) => t.id !== track.id);
      }
      toast("Added to Liked Songs");
      return [{ ...track, src: track.source === "file" ? "" : track.src }, ...prev];
    });
  }, [toast]);

  const [sheet, setSheet] = useState<{ title: string; body: React.ReactNode } | null>(null);
  const closeSheet = () => setSheet(null);

  const createPlaylist = useCallback((onCreated?: (p: Playlist) => void) => {
    let name = "";
    setSheet({
      title: "New playlist",
      body: (
        <div>
          <Input
            placeholder="Playlist name" maxLength={60} autoFocus
            onChange={(e) => { name = e.target.value; }}
            onKeyDown={(e) => { if (e.key === "Enter") (e.currentTarget.nextElementSibling?.querySelector("button:last-child") as HTMLButtonElement)?.click(); }}
          />
          <div className="flex gap-2.5 justify-end mt-4">
            <Button variant="secondary" onClick={closeSheet}>Cancel</Button>
            <Button onClick={() => {
              setPlaylists((prev) => {
                const playlist: Playlist = {
                  id: `pl:${Date.now()}`,
                  name: name.trim() || `My Playlist ${prev.length + 1}`,
                  tracks: [], createdAt: Date.now(),
                };
                if (onCreated) onCreated(playlist);
                return [playlist, ...prev];
              });
              closeSheet();
              toast("Playlist created");
            }}>Create</Button>
          </div>
        </div>
      ),
    });
  }, [toast]);

  const addToPlaylist = useCallback((playlist: Playlist, track: Track) => {
    setPlaylists((prev) => prev.map((p) => {
      if (p.id !== playlist.id) return p;
      if (p.tracks.some((t) => t.id === track.id)) return p;
      return { ...p, tracks: [...p.tracks, { ...track, src: track.source === "file" ? "" : track.src }] };
    }));
    toast(`Added to ${playlist.name}`);
  }, [toast]);

  const openAddToPlaylist = useCallback((track: Track) => {
    setSheet({
      title: `Add “${track.title}” to…`,
      body: (
        <div className="flex flex-col">
          {playlists.map((playlist) => {
            const has = playlist.tracks.some((t) => t.id === track.id);
            return (
              <button key={playlist.id} type="button" disabled={has}
                className="flex items-center gap-3 min-h-[54px] px-2 rounded-2xl text-left hover:bg-white/6 disabled:opacity-45"
                onClick={() => { addToPlaylist(playlist, track); closeSheet(); }}>
                <span className="w-6 text-center">♪</span>
                <span className="flex-1">{playlist.name}{has ? " · already added" : ""}</span>
              </button>
            );
          })}
          <button type="button" className="flex items-center gap-3 min-h-[54px] px-2 rounded-2xl text-left hover:bg-white/6"
            onClick={() => createPlaylist((p) => addToPlaylist(p, track))}>
            <span className="w-6 text-center">＋</span>
            <span className="flex-1">New playlist</span>
          </button>
        </div>
      ),
    });
  }, [addToPlaylist, createPlaylist, playlists]);

  const openTrackMenu = useCallback((track: Track, context: { playlistId?: string; fileList?: boolean } = {}) => {
    const items: { icon: string; label: string; danger?: boolean; onClick: () => void }[] = [
      {
        icon: isLiked(track) ? "♥" : "♡",
        label: isLiked(track) ? "Remove from Liked Songs" : "Add to Liked Songs",
        onClick: () => { toggleLike(track); closeSheet(); },
      },
      { icon: "＋", label: "Add to playlist", onClick: () => openAddToPlaylist(track) },
    ];
    if (track.artistId) {
      items.push({
        icon: "🎤", label: `Go to artist · ${track.artist}`,
        onClick: () => { closeSheet(); navigate({ kind: "artist", artistId: track.artistId!, name: track.artist, cover: track.cover }); },
      });
    }
    if (track.albumId && track.album) {
      items.push({
        icon: "💿", label: `Go to album · ${track.album}`,
        onClick: () => {
          closeSheet();
          navigate({ kind: "album", album: { id: track.albumId!, title: track.album!, artist: track.artist, artistId: track.artistId, cover: track.cover } });
        },
      });
    }
    if (context.playlistId) {
      items.push({
        icon: "✕", label: "Remove from this playlist", danger: true,
        onClick: () => {
          setPlaylists((prev) => prev.map((p) =>
            p.id === context.playlistId ? { ...p, tracks: p.tracks.filter((t) => t.id !== track.id) } : p));
          toast("Removed from playlist");
          closeSheet();
        },
      });
    }
    if (context.fileList && track.fileId) {
      items.push({
        icon: "🗑", label: "Delete file", danger: true,
        onClick: async () => {
          try { await idbDelete(track.fileId!); } catch { /* still drop from UI */ }
          setFileTracks((prev) => prev.filter((t) => t.fileId !== track.fileId));
          toast("File deleted");
          closeSheet();
        },
      });
    }
    setSheet({
      title: `${track.title} — ${track.artist}`,
      body: (
        <div className="flex flex-col">
          {items.map((item) => (
            <button key={item.label} type="button" onClick={item.onClick}
              className={cn("flex items-center gap-3 min-h-[54px] px-2 rounded-2xl text-left hover:bg-white/6", item.danger && "text-rose-400")}>
              <span className="w-6 text-center">{item.icon}</span>
              <span className="flex-1">{item.label}</span>
            </button>
          ))}
        </div>
      ),
    });
  }, [isLiked, navigate, openAddToPlaylist, toast, toggleLike]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const addDeviceFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    let added = 0;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith("audio/") && !/\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i.test(file.name)) continue;
      const record = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name: file.name, blob: file, addedAt: Date.now() };
      try {
        await idbPut(record);
        setFileTracks((prev) => [fileRecordToTrack(record), ...prev]);
        added += 1;
      } catch { /* storage full / unavailable */ }
    }
    toast(added ? `${added} file${added === 1 ? "" : "s"} added to My Files` : "No audio files were added");
  };

  /* ------------------------------------------------------------------ PWA */
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [showInstallHint, setShowInstallHint] = useState(false);
  const isStandalone = useMemo(
    () => window.matchMedia("(display-mode: standalone)").matches || (window.navigator as any).standalone === true,
    []
  );
  const isIos = useMemo(
    () => /iphone|ipad|ipod/i.test(window.navigator.userAgent) ||
      (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1),
    []
  );
  const canInstall = !isStandalone && (Boolean(installPrompt) || isIos);

  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallPrompt(e); };
    const onInstalled = () => { setInstallPrompt(null); setShowInstallHint(false); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    const onControllerChange = () => {
      // A new worker took over after a deploy: reload once so Android
      // actually runs the fresh build instead of the cached old one.
      if (!hadController || reloading) return;
      reloading = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    const register = async () => {
      try {
        const registration = await navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
        const promote = (worker: ServiceWorker | null) => worker?.postMessage({ type: "SKIP_WAITING" });
        if (registration.waiting) promote(registration.waiting);
        registration.addEventListener("updatefound", () => {
          const worker = registration.installing;
          worker?.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) promote(worker);
          });
        });
        registration.update().catch(() => { /* offline */ });
      } catch { /* file:// or unsupported */ }
    };
    if (document.readyState === "complete") void register();
    else window.addEventListener("load", () => void register(), { once: true });
    return () => navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  }, []);

  const installApp = async () => {
    if (installPrompt) {
      installPrompt.prompt();
      try {
        const choice = await installPrompt.userChoice;
        if (choice?.outcome === "accepted") setInstallPrompt(null);
      } catch { /* dismissed */ }
      setInstallPrompt(null);
      return;
    }
    setShowInstallHint((v) => !v);
  };

  /* ------------------------------------------------------------- rendering */
  const playerState: PlayerState = {
    current, queue, isPlaying, isBuffering, shuffle, repeat,
    progress, currentTime, totalTime,
  };

  const trackList = (tracks: Track[], context: { playlistId?: string; fileList?: boolean; showAlbum?: boolean } = {}) => (
    <div className="flex flex-col">
      {tracks.map((track, i) => (
        <TrackRow
          key={track.id}
          track={track}
          index={i}
          isCurrent={current?.id === track.id}
          isPlaying={isPlaying}
          showAlbum={context.showAlbum}
          onPlay={() => playFromList(tracks, i)}
          onMenu={() => openTrackMenu(track, context)}
        />
      ))}
    </div>
  );

  const sectionHead = (title: string, note?: string, action?: React.ReactNode) => (
    <div className="flex items-baseline justify-between gap-2.5 mt-[22px] mb-2.5 px-0.5">
      <h2 className="text-[17px] font-extrabold">{title}</h2>
      {action || (note ? <span className="text-xs opacity-55">{note}</span> : null)}
    </div>
  );

  const albumCard = (album: Album, i: number) => (
    <button key={album.id} type="button" onClick={() => navigate({ kind: "album", album })}
      className="row-in shrink-0 w-[138px] snap-start text-left" style={{ animationDelay: `${Math.min(i, 10) * 45}ms` }}>
      <Card className="p-3 rounded-[18px] transition-transform hover:-translate-y-0.5 active:scale-95">
        <Cover src={album.coverSmall || album.cover} className="w-full aspect-square rounded-[13px] shadow-lg" />
        <strong className="block mt-2.5 text-[13.5px] truncate">{album.title}</strong>
        <small className="block mt-0.5 text-xs opacity-60 truncate">
          {album.year ? `${album.artist} · ${album.year}` : album.artist}
        </small>
      </Card>
    </button>
  );

  const playlistCard = (playlist: Playlist, i: number) => (
    <button key={playlist.id} type="button" onClick={() => navigate({ kind: "playlist", id: playlist.id })}
      className="row-in shrink-0 w-[138px] snap-start text-left" style={{ animationDelay: `${Math.min(i, 10) * 45}ms` }}>
      <Card className="p-3 rounded-[18px] transition-transform hover:-translate-y-0.5 active:scale-95">
        {playlist.tracks[0] ? (
          <Cover src={playlist.tracks[0].coverSmall || playlist.tracks[0].cover} className="w-full aspect-square rounded-[13px] shadow-lg" />
        ) : (
          <span className="flex w-full aspect-square items-center justify-center rounded-[13px] text-[40px] text-white bg-gradient-to-br from-violet-700 to-fuchsia-500">♪</span>
        )}
        <strong className="block mt-2.5 text-[13.5px] truncate">{playlist.name}</strong>
        <small className="block mt-0.5 text-xs opacity-60 truncate">{playlist.tracks.length} songs</small>
      </Card>
    </button>
  );

  const emptyNote = (text: string) => (
    <p className="px-1.5 py-3.5 text-[13.5px] opacity-60 leading-relaxed">{text}</p>
  );

  const playButtons = (tracks: Track[], extra: React.ReactNode = null) => (
    <div className="flex flex-wrap gap-2.5 my-4">
      <Button disabled={!tracks.length} title={!tracks.length ? "Nothing to play yet" : undefined}
        onClick={() => tracks.length ? playFromList(tracks, 0) : toast("Nothing to play yet")}>
        <Play className="fill-current" /> Play
      </Button>
      <Button variant="secondary" disabled={!tracks.length} title={!tracks.length ? "Nothing to play yet" : undefined}
        onClick={() => {
          if (!tracks.length) { toast("Nothing to play yet"); return; }
          setShuffle(true);
          playFromList(tracks, Math.floor(Math.random() * tracks.length));
        }}>
        <Shuffle /> Shuffle
      </Button>
      {extra}
    </div>
  );

  const detailHero = (opts: { cover?: string; art?: string; title: string; sub?: string; meta?: string; round?: boolean }) => (
    <Card className="row-in mt-1.5">
      <CardContent className="flex items-center gap-[18px] p-[18px]">
        {opts.cover ? (
          <Cover src={opts.cover} eager className={cn("size-[124px] shrink-0 shadow-2xl", opts.round ? "rounded-full" : "rounded-[18px]")} />
        ) : (
          <span className={cn(
            "flex size-[124px] shrink-0 items-center justify-center text-[52px] text-white shadow-2xl bg-gradient-to-br from-violet-700 to-fuchsia-500",
            opts.round ? "rounded-full" : "rounded-[18px]"
          )}>{opts.art || "♪"}</span>
        )}
        <div className="min-w-0">
          <h2 className="text-[22px] font-extrabold leading-tight">{opts.title}</h2>
          {opts.sub && <p className="mt-1 text-sm opacity-60">{opts.sub}</p>}
          {opts.meta && <p className="mt-2 text-[12.5px] opacity-55">{opts.meta}</p>}
        </div>
      </CardContent>
    </Card>
  );

  const backButton = (
    <button type="button" onClick={goBack}
      className="inline-flex items-center gap-1 py-2 pr-1.5 text-sm font-bold text-violet-300 hover:opacity-80">
      <ChevronLeft className="size-5" /> Back
    </button>
  );

  const renderDetail = () => {
    if (route.kind === "liked") {
      return (
        <>
          {backButton}
          {detailHero({ art: "♥", title: "Liked Songs", sub: "Your favourites, in one place", meta: `${likedTracks.length} songs` })}
          {playButtons(likedTracks)}
          {likedTracks.length
            ? trackList(likedTracks, { showAlbum: true })
            : emptyNote("No liked songs yet. Tap the heart on any song and it lands here.")}
        </>
      );
    }
    if (route.kind === "local") {
      return (
        <>
          {backButton}
          {detailHero({ cover: FALLBACK_COVER, title: "My Playlist", sub: "Mehrad Hidden · local files", meta: `${localTracks.length} tracks · full length` })}
          {playButtons(localTracks)}
          {trackList(localTracks)}
        </>
      );
    }
    if (route.kind === "files") {
      return (
        <>
          {backButton}
          {detailHero({ art: "📁", title: "My Files", sub: "Audio stored on this device", meta: `${fileTracks.length} files · full length` })}
          {playButtons(fileTracks, (
            <Button variant="secondary" onClick={() => fileInputRef.current?.click()}>
              <Plus /> Add audio files
            </Button>
          ))}
          {fileTracks.length
            ? trackList(fileTracks, { fileList: true })
            : emptyNote("No files yet. Add audio from your device and it stays here, offline, in your library.")}
        </>
      );
    }
    if (route.kind === "playlist") {
      const playlist = playlists.find((p) => p.id === route.id);
      if (!playlist) return <>{backButton}{emptyNote("This playlist no longer exists.")}</>;
      return (
        <>
          {backButton}
          {detailHero({
            cover: playlist.tracks[0]?.cover, art: "♪", title: playlist.name,
            sub: "Your playlist", meta: `${playlist.tracks.length} songs`,
          })}
          {playButtons(playlist.tracks, (
            <>
              <Button variant="secondary" onClick={() => {
                let name = playlist.name;
                setSheet({
                  title: "Rename playlist",
                  body: (
                    <div>
                      <Input defaultValue={playlist.name} maxLength={60} autoFocus onChange={(e) => { name = e.target.value; }} />
                      <div className="flex gap-2.5 justify-end mt-4">
                        <Button variant="secondary" onClick={closeSheet}>Cancel</Button>
                        <Button onClick={() => {
                          setPlaylists((prev) => prev.map((p) => p.id === playlist.id ? { ...p, name: name.trim() || p.name } : p));
                          closeSheet();
                        }}>Save</Button>
                      </div>
                    </div>
                  ),
                });
              }}>
                <Pencil /> Rename
              </Button>
              <Button variant="destructive" onClick={() => setSheet({
                title: "Delete playlist?",
                body: (
                  <div>
                    <p className="text-sm opacity-70 leading-relaxed">
                      “{playlist.name}” and its {playlist.tracks.length} songs will be removed from your library.
                    </p>
                    <div className="flex gap-2.5 justify-end mt-4">
                      <Button variant="secondary" onClick={closeSheet}>Cancel</Button>
                      <Button onClick={() => {
                        setPlaylists((prev) => prev.filter((p) => p.id !== playlist.id));
                        toast("Playlist deleted");
                        closeSheet();
                        navigate({ kind: "library" });
                      }}>Delete</Button>
                    </div>
                  </div>
                ),
              })}>
                <Trash2 /> Delete
              </Button>
            </>
          ))}
          {playlist.tracks.length
            ? trackList(playlist.tracks, { playlistId: playlist.id, showAlbum: true })
            : emptyNote("This playlist is empty. Use ⋯ on any song to add it here.")}
        </>
      );
    }
    if (route.kind === "album") {
      const album = route.album;
      const saved = savedAlbums.some((a) => a.id === album.id);
      return (
        <>
          {backButton}
          {detailHero({
            cover: album.cover, title: album.title, sub: album.artist,
            meta: [album.year, album.trackCount ? `${album.trackCount} songs` : null, "30s previews"].filter(Boolean).join(" · "),
          })}
          {playButtons(detailTracks || [], (
            <>
              <Button variant="secondary" className={cn(saved && "text-violet-300 border-violet-400/50")}
                onClick={() => {
                  setSavedAlbums((prev) => saved
                    ? prev.filter((a) => a.id !== album.id)
                    : [{ id: album.id, title: album.title, artist: album.artist, artistId: album.artistId, cover: album.cover, year: album.year }, ...prev]);
                  toast(saved ? "Album removed from library" : "Album saved to library");
                }}>
                {saved ? "✓ Saved in Library" : "＋ Save album"}
              </Button>
              {album.artistId && (
                <Button variant="secondary"
                  onClick={() => navigate({ kind: "artist", artistId: album.artistId!, name: album.artist, cover: album.cover })}>
                  🎤 {album.artist}
                </Button>
              )}
            </>
          ))}
          {detailStatus && <p className="py-5 px-4 text-sm opacity-60 text-center">{detailStatus}</p>}
          {detailTracks === null
            ? <TrackSkeletonRows />
            : trackList(detailTracks)}
        </>
      );
    }
    if (route.kind === "artist") {
      const isAudius = route.artistId.startsWith("audius-user:");
      const heroCover = detailTracks?.[0]?.cover || detailAlbums[0]?.cover || route.cover;
      return (
        <>
          {backButton}
          {detailHero({
            cover: heroCover, art: "🎤", title: route.name, round: true,
            sub: isAudius ? "Artist · Audius" : "Artist",
            meta: isAudius ? "Full tracks" : `${detailAlbums.length} albums · catalogue previews 30s`,
          })}
          {playButtons(detailTracks || [])}
          {detailStatus && <p className="py-5 px-4 text-sm opacity-60 text-center">{detailStatus}</p>}
          {detailTracks === null ? <TrackSkeletonRows /> : (
            <>
              {detailTracks.length > 0 && (
                <>
                  {sectionHead("Top Songs")}
                  {trackList(detailTracks, { showAlbum: true })}
                </>
              )}
              {detailAlbums.length > 0 && (
                <>
                  {sectionHead("Albums")}
                  <div className="flex gap-3 overflow-x-auto no-scrollbar snap-x pb-2.5 px-0.5">
                    {detailAlbums.map((album, i) => albumCard(album, i))}
                  </div>
                </>
              )}
            </>
          )}
        </>
      );
    }
    return null;
  };

  const renderHome = () => (
    <>
      <div className="grid grid-cols-2 gap-2.5 mt-1">
        <button type="button" onClick={() => navigate({ kind: "liked" })} className="text-left">
          <Card className="row-in flex items-center gap-3 p-3.5 rounded-[18px] transition-transform hover:-translate-y-0.5 active:scale-[.97]">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-[13px] text-xl text-white bg-gradient-to-br from-violet-600 to-pink-500 shadow-lg">
              <Heart className="size-5 fill-current" />
            </span>
            <span className="min-w-0">
              <strong className="block truncate text-[14.5px]">Liked Songs</strong>
              <small className="block truncate text-xs opacity-60">{likedTracks.length} songs</small>
            </span>
          </Card>
        </button>
        <button type="button" onClick={() => navigate({ kind: "local" })} className="text-left">
          <Card className="row-in flex items-center gap-3 p-3.5 rounded-[18px] transition-transform hover:-translate-y-0.5 active:scale-[.97]" >
            <span className="flex size-11 shrink-0 items-center justify-center rounded-[13px] text-xl text-white bg-gradient-to-br from-violet-500 to-fuchsia-500 shadow-lg">
              <Music2 className="size-5" />
            </span>
            <span className="min-w-0">
              <strong className="block truncate text-[14.5px]">My Playlist</strong>
              <small className="block truncate text-xs opacity-60">7 local tracks · full</small>
            </span>
          </Card>
        </button>
      </div>

      {sectionHead("Your Playlists", undefined, (
        <button type="button" onClick={() => createPlaylist()} className="text-[13.5px] font-bold text-violet-300 px-1 py-1.5">+ New</button>
      ))}
      {playlists.length ? (
        <div className="flex gap-3 overflow-x-auto no-scrollbar snap-x pb-2.5 px-0.5">
          {playlists.map((p, i) => playlistCard(p, i))}
        </div>
      ) : emptyNote("No playlists yet. Tap + New and build your own mix.")}

      {sectionHead("Albums for You", "iTunes catalogue")}
      {homeAlbums === null ? (
        <div className="flex gap-3 overflow-hidden pb-2.5" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="shrink-0 w-[138px] p-3">
              <div className="skeleton-cover w-full aspect-square rounded-[13px] bg-white/8 animate-pulse" />
              <div className="h-3.5 mt-2.5 rounded-full bg-white/10 animate-pulse" />
              <div className="h-3 mt-2 w-2/3 rounded-full bg-white/8 animate-pulse" />
            </div>
          ))}
        </div>
      ) : homeAlbums.length ? (
        <div className="flex gap-3 overflow-x-auto no-scrollbar snap-x pb-2.5 px-0.5">
          {homeAlbums.map((album, i) => albumCard(album, i))}
        </div>
      ) : emptyNote("Albums will appear here when you're online.")}

      {sectionHead("Trending · Full Tracks", "Audius")}
      {trending === null ? (
        <>
          <p className="py-2 text-sm opacity-60 text-center" role="status">Loading trending full tracks…</p>
          <TrackSkeletonRows />
        </>
      ) : homeError ? (
        <div className="py-5 px-4 text-center">
          <p className="text-sm text-rose-400">{homeError}</p>
          <Button className="mt-3" onClick={() => void loadHome(true)}>Try again</Button>
        </div>
      ) : trending.length ? (
        trackList(trending)
      ) : (
        <p className="py-5 px-4 text-sm opacity-60 text-center">No trending tracks right now.</p>
      )}
    </>
  );

  const renderSearch = () => (
    <>
      <div className="flex gap-2 mt-1 mb-1 overflow-x-auto no-scrollbar" role="tablist" aria-label="Search filter">
        {(["all", "songs", "albums", "artists"] as const).map((f) => (
          <button key={f} type="button" role="tab" aria-selected={filter === f}
            onClick={() => setFilter(f)}
            className={cn(
              "shrink-0 min-h-[38px] px-4 rounded-full text-[13.5px] font-semibold capitalize border transition-transform active:scale-95",
              filter === f
                ? "text-white border-transparent bg-gradient-to-br from-violet-500 to-fuchsia-500 shadow-lg"
                : "opacity-65 border-violet-200/15 bg-white/6"
            )}>
            {f}
          </button>
        ))}
      </div>
      {searchStatus && (
        <p className="py-5 px-4 text-sm opacity-60 text-center leading-relaxed" role="status">{searchStatus}</p>
      )}
      {results && (
        <>
          {results.artists.length > 0 && (
            <>
              {sectionHead("Artists")}
              <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2.5 px-0.5">
                {results.artists.map((artist, i) => (
                  <button key={artist.id} type="button"
                    onClick={() => navigate({ kind: "artist", artistId: artist.id, name: artist.name, cover: artist.cover })}
                    className="row-in shrink-0 w-[104px] text-center transition-transform hover:-translate-y-0.5"
                    style={{ animationDelay: `${Math.min(i, 10) * 45}ms` }}>
                    {artist.cover ? (
                      <Cover src={artist.cover} className="size-[92px] rounded-full mx-auto border-2 border-violet-200/20 shadow-xl" />
                    ) : (
                      <span className="flex size-[92px] mx-auto items-center justify-center rounded-full text-[34px] font-extrabold text-white bg-gradient-to-br from-violet-700 to-fuchsia-500 shadow-xl">
                        {(artist.name || "?").trim().charAt(0).toUpperCase()}
                      </span>
                    )}
                    <strong className="block mt-2 text-[13px] truncate">{artist.name}</strong>
                    <small className="block text-[11.5px] opacity-55 truncate">{artist.genre}</small>
                  </button>
                ))}
              </div>
            </>
          )}
          {results.albums.length > 0 && (
            <>
              {sectionHead("Albums", "tap to open")}
              <div className="flex gap-3 overflow-x-auto no-scrollbar snap-x pb-2.5 px-0.5">
                {results.albums.map((album, i) => albumCard(album, i))}
              </div>
            </>
          )}
          {results.full.length > 0 && (
            <>
              {sectionHead("Full Tracks", "Audius · whole song")}
              {trackList(results.full)}
            </>
          )}
          {results.songs.length > 0 && (
            <>
              {sectionHead("Songs", "iTunes · 30s previews")}
              {trackList(results.songs, { showAlbum: true })}
            </>
          )}
        </>
      )}
    </>
  );

  const libRow = (
    thumb: React.ReactNode, title: string, sub: string, onClick: () => void, i = 0
  ) => (
    <button key={title + sub} type="button" onClick={onClick}
      className="row-in text-left" style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }}>
      <Card className="flex items-center gap-3.5 p-2.5 pr-3.5 rounded-[18px] transition-transform hover:-translate-y-px active:scale-[.98]">
        {thumb}
        <span className="flex-1 min-w-0">
          <strong className="block truncate text-[15px]">{title}</strong>
          <small className="block truncate text-[12.5px] opacity-60 mt-0.5">{sub}</small>
        </span>
      </Card>
    </button>
  );

  const renderLibrary = () => (
    <>
      {sectionHead("Your Library", undefined, (
        <button type="button" onClick={() => createPlaylist()} className="text-[13.5px] font-bold text-violet-300 px-1 py-1.5">+ Playlist</button>
      ))}
      <div className="flex flex-col gap-2">
        {libRow(
          <span className="flex size-[54px] shrink-0 items-center justify-center rounded-[13px] text-2xl text-white bg-gradient-to-br from-violet-600 to-pink-500">
            <Heart className="size-6 fill-current" />
          </span>,
          "Liked Songs", `${likedTracks.length} songs`, () => navigate({ kind: "liked" })
        )}
        {libRow(
          <Cover src={FALLBACK_COVER} className="size-[54px] rounded-[13px] shrink-0" />,
          "My Playlist", "Local files · full tracks", () => navigate({ kind: "local" }), 1
        )}
        {libRow(
          <span className="flex size-[54px] shrink-0 items-center justify-center rounded-[13px] text-2xl text-white bg-gradient-to-br from-indigo-600 to-violet-500">
            <FolderOpen className="size-6" />
          </span>,
          "My Files",
          fileTracks.length ? `${fileTracks.length} files on this device` : "Audio from this device",
          () => navigate({ kind: "files" }), 2
        )}
      </div>

      {sectionHead("Playlists")}
      {playlists.length ? (
        <div className="flex flex-col gap-2">
          {playlists.map((playlist, i) => libRow(
            playlist.tracks[0] ? (
              <Cover src={playlist.tracks[0].coverSmall || playlist.tracks[0].cover} className="size-[54px] rounded-[13px] shrink-0" />
            ) : (
              <span className="flex size-[54px] shrink-0 items-center justify-center rounded-[13px] text-2xl text-white bg-gradient-to-br from-violet-700 to-fuchsia-500">♪</span>
            ),
            playlist.name, `Playlist · ${playlist.tracks.length} songs`,
            () => navigate({ kind: "playlist", id: playlist.id }), i
          ))}
        </div>
      ) : emptyNote("No playlists yet — tap + Playlist to create one.")}

      {sectionHead("Saved Albums")}
      {savedAlbums.length ? (
        <div className="flex gap-3 overflow-x-auto no-scrollbar snap-x pb-2.5 px-0.5">
          {savedAlbums.map((album, i) => albumCard(album, i))}
        </div>
      ) : emptyNote("No saved albums yet. Open any album and tap Save album.")}
    </>
  );

  const renderProfile = () => {
    const stats = [
      { label: "Liked songs", value: likedTracks.length, onClick: () => navigate({ kind: "liked" }) },
      { label: "Playlists", value: playlists.length, onClick: () => navigate({ kind: "library" }) },
      { label: "Saved albums", value: savedAlbums.length, onClick: () => navigate({ kind: "library" }) },
      { label: "My files", value: fileTracks.length, onClick: () => navigate({ kind: "files" }) },
    ];
    const isPhoto = profile.avatar.startsWith("data:");
    return (
      <>
        <Card className="row-in mt-1">
          <CardContent className="flex flex-col items-center text-center p-6">
            <Avatar className="size-24">
              {isPhoto
                ? <AvatarImage src={profile.avatar} alt={profile.name} />
                : <AvatarFallback className="text-[44px]">{profile.avatar}</AvatarFallback>}
            </Avatar>
            <h2 className="mt-4 text-[22px] font-extrabold">{profile.name}</h2>
            <p className="mt-1 text-sm opacity-60">Your music, on this device · no account needed</p>
            <div className="flex flex-wrap justify-center gap-2 mt-4">
              {AVATAR_CHOICES.map((emoji) => (
                <button key={emoji} type="button" aria-label={`Use avatar ${emoji}`}
                  onClick={() => setProfile((p) => ({ ...p, avatar: emoji }))}
                  className={cn(
                    "size-11 rounded-full text-xl flex items-center justify-center border transition-transform active:scale-90",
                    profile.avatar === emoji ? "border-fuchsia-400 bg-violet-500/30" : "border-violet-200/15 bg-white/6"
                  )}>
                  {emoji}
                </button>
              ))}
              <label className="size-11 rounded-full flex items-center justify-center border border-violet-200/15 bg-white/6 cursor-pointer active:scale-90 transition-transform" aria-label="Upload avatar photo">
                <Plus className="size-5" />
                <input type="file" accept="image/*" className="hidden" onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => setProfile((p) => ({ ...p, avatar: String(reader.result) }));
                  reader.readAsDataURL(file);
                }} />
              </label>
            </div>
            <div className="w-full max-w-[340px] mt-5 text-left">
              <label htmlFor="profileName" className="text-[13px] font-semibold opacity-70">Display name</label>
              <Input
                id="profileName" className="mt-1.5" maxLength={40}
                value={profile.name}
                onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))}
                placeholder="Your name"
              />
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-2 gap-2.5 mt-3">
          {stats.map((stat) => (
            <button key={stat.label} type="button" onClick={stat.onClick} className="text-left">
              <Card className="p-4 rounded-[18px] transition-transform hover:-translate-y-0.5 active:scale-[.97]">
                <div className="text-[26px] font-extrabold leading-none bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent">
                  {stat.value}
                </div>
                <div className="mt-1.5 text-[13px] opacity-60">{stat.label}</div>
              </Card>
            </button>
          ))}
        </div>

        <Card className="mt-3">
          <CardHeader>
            <CardTitle>Quick access</CardTitle>
            <CardDescription>Jump straight to your music</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Button variant="secondary" className="justify-start" onClick={() => navigate({ kind: "liked" })}>
              <Heart /> Liked Songs · {likedTracks.length}
            </Button>
            <Button variant="secondary" className="justify-start" onClick={() => navigate({ kind: "library" })}>
              <Library /> My playlists · {playlists.length}
            </Button>
            <Button variant="secondary" className="justify-start" onClick={() => navigate({ kind: "local" })}>
              <Music2 /> My Playlist · 7 local tracks
            </Button>
          </CardContent>
        </Card>

        <Card className="mt-3">
          <CardHeader>
            <CardTitle>Settings</CardTitle>
            <CardDescription>Theme and app install</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Button variant="secondary" className="justify-start"
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}>
              {theme === "dark" ? <Sun /> : <Moon />}
              Theme · {theme === "dark" ? "Dark" : "Light"}
            </Button>
            {canInstall ? (
              <Button className="justify-start" onClick={() => void installApp()}>
                <Download /> Install app
              </Button>
            ) : (
              <p className="text-sm opacity-60 px-1 py-1">
                {isStandalone ? "App is installed on this device." : "Install becomes available from your browser menu."}
              </p>
            )}
            {showInstallHint && (
              <p className="text-sm leading-relaxed rounded-2xl bg-violet-500/15 border border-violet-200/15 px-4 py-3">
                To install: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.
              </p>
            )}
          </CardContent>
        </Card>
      </>
    );
  };

  const navItems = [
    { key: "home", label: "Home", icon: Home },
    { key: "search", label: "Search", icon: Search },
    { key: "library", label: "Library", icon: Library },
    { key: "profile", label: "Profile", icon: User },
  ] as const;
  const activeNav = DETAIL_KINDS.includes(route.kind) ? "library" : route.kind;
  const viewTitle =
    route.kind === "home" ? "Home"
    : route.kind === "search" ? "Search"
    : route.kind === "library" ? "Your Library"
    : route.kind === "profile" ? "Profile"
    : "";

  return (
    <div className="relative flex min-h-dvh flex-col">
      <div className="backdrop" aria-hidden="true">
        <span className="orb orb-a" /><span className="orb orb-b" /><span className="orb orb-c" />
      </div>

      <main className="relative flex-1 min-h-0 w-full lg:w-[min(1120px,100%-40px)] lg:mx-auto lg:mt-[26px] lg:mb-2.5 lg:grid lg:grid-cols-[440px_1fr] lg:gap-5">
        <section aria-label="Music"
          className="glass-panel flex h-full min-h-0 flex-col w-[min(560px,100%)] mx-auto px-4 pt-[calc(10px+var(--safe-top))] lg:w-auto lg:mx-0 lg:px-[22px] lg:pt-[22px] lg:rounded-3xl lg:max-h-[calc(100dvh-110px)] border-0 lg:border">
          <header className="flex items-center justify-between gap-3 px-0.5 pt-1.5 pb-3">
            <div className="flex items-center gap-3 min-w-0">
              <img src="icons/logo.svg" alt="" aria-hidden="true" className="size-[46px] rounded-[14px] shadow-[0_10px_24px_rgba(124,58,237,.45)]" />
              <div className="min-w-0">
                <h1 className="text-[19px] leading-tight font-extrabold tracking-[.2px] whitespace-nowrap">Music Player</h1>
                <p className="text-[12.5px] opacity-60 mt-px">{viewTitle}</p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {canInstall && (
                <Button size="sm" onClick={() => void installApp()} aria-label="Install app">
                  <Download /> Install
                </Button>
              )}
              <button type="button" aria-label="Toggle light / dark theme" title="Toggle theme"
                onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
                className="size-11 rounded-full flex items-center justify-center opacity-70 hover:bg-white/8 active:scale-90 transition-transform">
                {theme === "dark" ? <Sun className="size-[22px]" /> : <Moon className="size-[22px]" />}
              </button>
              <button type="button" aria-label="Open profile" title="Profile"
                onClick={() => navigate({ kind: "profile" })}
                className="ml-0.5 rounded-full active:scale-90 transition-transform">
                <Avatar className="size-11">
                  {profile.avatar.startsWith("data:")
                    ? <AvatarImage src={profile.avatar} alt={profile.name} />
                    : <AvatarFallback className="text-xl">{profile.avatar}</AvatarFallback>}
                </Avatar>
              </button>
            </div>
          </header>

          {showInstallHint && route.kind !== "profile" && (
            <p className="mb-3 rounded-2xl bg-violet-500/15 border border-violet-200/15 px-4 py-3 text-[13.5px] leading-relaxed" role="status">
              To install: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.
            </p>
          )}

          {/* Persistent search: outside the switchable views, so it can
              never vanish after navigation or reload on Android/desktop. */}
          <form
            role="search"
            className="glass-panel flex shrink-0 items-center gap-2.5 h-[54px] rounded-full pl-4 pr-2 mb-3.5 transition-shadow focus-within:ring-4 focus-within:ring-violet-500/30"
            onSubmit={(e) => {
              e.preventDefault();
              navigate({ kind: "search" });
              void runSearch(query, filter);
              (document.activeElement as HTMLElement)?.blur();
            }}
          >
            <Search className="size-5 shrink-0 opacity-60" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              onFocus={() => { if (query.trim() && route.kind !== "search") navigate({ kind: "search" }); }}
              placeholder="Search songs, albums, artists…"
              autoComplete="off"
              enterKeyHint="search"
              aria-label="Search songs, albums, artists"
              className="flex-1 min-w-0 bg-transparent border-none outline-none text-base placeholder:opacity-55 [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button type="button" aria-label="Clear search"
                onClick={() => setQuery("")}
                className="size-10 shrink-0 rounded-full flex items-center justify-center opacity-60 hover:bg-white/8">
                <X className="size-5" />
              </button>
            )}
          </form>

          {/* Desktop navigation (bottom nav is mobile-only) */}
          <nav aria-label="Main" className="hidden lg:flex gap-2 mb-3">
            {navItems.map(({ key, label, icon: Icon }) => (
              <button key={key} type="button" onClick={() => navigate({ kind: key } as Route)}
                className={cn(
                  "flex items-center gap-2 h-10 px-4 rounded-full text-sm font-semibold border transition-transform active:scale-95",
                  activeNav === key
                    ? "text-white border-transparent bg-gradient-to-br from-violet-500 to-fuchsia-500 shadow-lg"
                    : "opacity-70 border-violet-200/15 bg-white/6 hover:opacity-100"
                )}>
                <Icon className="size-4" /> {label}
              </button>
            ))}
          </nav>

          <div className="flex-1 min-h-0 relative">
            <div key={route.kind + ("id" in route ? String((route as any).id || "") : "")} className="view-scroll">
              {route.kind === "home" && renderHome()}
              {route.kind === "search" && renderSearch()}
              {route.kind === "library" && renderLibrary()}
              {route.kind === "profile" && renderProfile()}
              {DETAIL_KINDS.includes(route.kind) && renderDetail()}
            </div>
          </div>
        </section>

        <NowPlaying
          state={playerState}
          open={npOpen}
          liked={isLiked(current)}
          onClose={() => setNpOpen(false)}
          onToggle={togglePlay}
          onNext={() => stepTrack(1)}
          onPrev={() => {
            if (audio.currentTime > 3) { audio.currentTime = 0; return; }
            stepTrack(-1);
          }}
          onSeek={(ratio) => {
            if (Number.isFinite(audio.duration) && audio.duration > 0) {
              audio.currentTime = ratio * audio.duration;
            }
          }}
          onShuffle={() => setShuffle((v) => !v)}
          onRepeat={() => {
            audio.loop = !audio.loop;
            setRepeat(audio.loop);
          }}
          onLike={() => toggleLike(current)}
          onAddToPlaylist={() => { if (current) openAddToPlaylist(current); }}
          onArtist={() => {
            if (!current) return;
            if (current.artistId) {
              setNpOpen(false);
              navigate({ kind: "artist", artistId: current.artistId, name: current.artist, cover: current.cover });
            } else toast(current.artist);
          }}
        />
      </main>

      <MiniPlayer
        state={playerState}
        onToggle={togglePlay}
        onNext={() => stepTrack(1)}
        onOpen={() => setNpOpen(true)}
      />

      <nav className="bottom-nav lg:hidden" aria-label="Main">
        {navItems.map(({ key, label, icon: Icon }) => (
          <button key={key} type="button" onClick={() => navigate({ kind: key } as Route)}
            className={cn(
              "flex flex-1 flex-col items-center justify-center gap-[3px] text-[11.5px] font-semibold transition-colors active:scale-95",
              activeNav === key ? "text-violet-300" : "opacity-55"
            )}>
            <Icon className={cn("size-6 transition-transform", activeNav === key && "-translate-y-0.5 scale-110")} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {sheet && (
        <>
          <div className="sheet-backdrop" onClick={closeSheet} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={sheet.title}>
            <div className="w-11 h-[5px] rounded-full bg-white/20 mx-auto mt-0.5 mb-3.5" aria-hidden="true" />
            <h3 className="text-[16.5px] font-extrabold mb-1.5 truncate">{sheet.title}</h3>
            {sheet.body}
          </div>
        </>
      )}

      {toastMsg && <div className="toast" role="status" aria-live="polite">{toastMsg}</div>}

      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        multiple
        hidden
        onChange={(e) => {
          void addDeviceFiles(e.target.files);
          e.target.value = "";
        }}
      />

      <footer className="relative hidden lg:block py-3 text-center text-[13px] opacity-55">
        Made with <span className="text-rose-500" aria-hidden="true">♥</span> by M3hdi.kve · Full tracks via Audius · Catalogue &amp; 30s previews via iTunes
      </footer>
    </div>
  );
}
