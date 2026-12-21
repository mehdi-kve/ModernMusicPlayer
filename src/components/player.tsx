import { memo, useEffect, useRef, useState } from "react";
import {
  Heart, ListPlus, MoreHorizontal, Pause, Play, Repeat, Shuffle,
  SkipBack, SkipForward, ChevronDown,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FALLBACK_COVER, type Track } from "@/lib/core";
import { cn } from "@/lib/utils";

/**
 * Cover image with a real fallback chain: shimmer placeholder while the
 * remote cover is pending, bundled local cover on error. Keyed by src in
 * Now Playing so the previous track's cover can never linger.
 */
export const Cover = memo(function Cover({
  src, alt = "", className, eager = false,
}: { src?: string; alt?: string; className?: string; eager?: boolean }) {
  const target = src || FALLBACK_COVER;
  const [current, setCurrent] = useState(target);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { setCurrent(target); setLoaded(false); }, [target]);
  return (
    <img
      src={current}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      referrerPolicy="no-referrer"
      onLoad={() => setLoaded(true)}
      onError={() => { if (current !== FALLBACK_COVER) setCurrent(FALLBACK_COVER); else setLoaded(true); }}
      className={cn(
        "object-cover bg-gradient-to-br from-violet-700 to-fuchsia-500",
        !loaded && "cover-shimmer",
        className
      )}
    />
  );
});

export function TrackSkeletonRows({ count = 5 }: { count?: number }) {
  return (
    <div aria-hidden="true" className="flex flex-col">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-2.5 py-2 min-h-[68px]">
          <Skeleton className="size-[52px] rounded-xl shrink-0" />
          <div className="flex-1 flex flex-col gap-2">
            <Skeleton className="h-3.5 w-[72%] rounded-full" />
            <Skeleton className="h-3 w-[45%] rounded-full" />
          </div>
          <Skeleton className="h-3 w-9 rounded-full" />
        </div>
      ))}
    </div>
  );
}

function badgeFor(track: Track): ["FULL" | "30s", "full" | "preview" | "local"] {
  if (track.source === "audius") return ["FULL", "full"];
  if (track.source === "itunes") return ["30s", "preview"];
  return ["FULL", "local"];
}

export const TrackRow = memo(function TrackRow({
  track, index, isCurrent, isPlaying, showAlbum, onPlay, onMenu,
}: {
  track: Track;
  index: number;
  isCurrent: boolean;
  isPlaying: boolean;
  showAlbum?: boolean;
  onPlay: () => void;
  onMenu: () => void;
}) {
  const [badgeText, badgeVariant] = badgeFor(track);
  const handlers = useRef({ onPlay, onMenu });
  handlers.current = { onPlay, onMenu };
  return (
    <div className="flex items-center row-in" style={{ animationDelay: `${Math.min(index, 12) * 28}ms` }}>
      <button
        type="button"
        onClick={() => handlers.current.onPlay()}
        aria-label={`Play ${track.title} by ${track.artist}`}
        className={cn(
          "flex flex-1 min-w-0 items-center gap-3 rounded-2xl px-2.5 py-2 min-h-[68px] text-left transition-colors hover:bg-white/6 active:scale-[.985]",
          isCurrent && "bg-violet-500/20"
        )}
      >
        <Cover src={track.coverSmall || track.cover} className="size-[52px] rounded-xl shrink-0 shadow-lg" />
        <span className="flex-1 min-w-0">
          <span className={cn("block truncate text-[15px] font-semibold", isCurrent && "text-violet-300")}>
            {track.title}
          </span>
          <span className="block truncate text-[13px] opacity-60 mt-0.5">
            {showAlbum && track.album ? `${track.artist} · ${track.album}` : track.artist}
          </span>
        </span>
        {isCurrent && isPlaying ? (
          <span className="eq" aria-hidden="true"><span /><span /><span /><span /></span>
        ) : (
          <span className="flex flex-col items-end gap-1 shrink-0">
            <span className="text-[12.5px] opacity-60 tabular-nums">{track.duration || "--:--"}</span>
            <Badge variant={badgeVariant}>{badgeText}</Badge>
          </span>
        )}
      </button>
      <button
        type="button"
        onClick={() => handlers.current.onMenu()}
        aria-label={`Options for ${track.title}`}
        className="shrink-0 size-10 rounded-full opacity-60 hover:opacity-100 hover:bg-white/6 flex items-center justify-center"
      >
        <MoreHorizontal className="size-5" />
      </button>
    </div>
  );
}, (a, b) =>
  a.track === b.track && a.index === b.index && a.isCurrent === b.isCurrent &&
  a.isPlaying === b.isPlaying && a.showAlbum === b.showAlbum);

export interface PlayerState {
  current: Track | null;
  queue: Track[];
  isPlaying: boolean;
  isBuffering: boolean;
  shuffle: boolean;
  repeat: boolean;
  progress: number;
  currentTime: string;
  totalTime: string;
}

export function MiniPlayer({
  state, onToggle, onNext, onOpen,
}: {
  state: PlayerState;
  onToggle: () => void;
  onNext: () => void;
  onOpen: () => void;
}) {
  const { current } = state;
  if (!current) return null;
  return (
    <div className="mini-player lg:hidden" role="region" aria-label="Mini player">
      <div className="absolute top-0 left-[18px] right-[18px] h-[3px] rounded-full bg-white/15 overflow-hidden">
        <div
          className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500"
          style={{ width: `${state.progress}%` }}
        />
      </div>
      <button type="button" onClick={onOpen} className="flex flex-1 min-w-0 items-center gap-3 text-left" aria-label="Open now playing">
        <Cover
          key={current.id}
          src={current.coverSmall || current.cover}
          className={cn("size-[50px] rounded-[13px] shrink-0", state.isPlaying && "beat")}
        />
        <span className="flex-1 min-w-0">
          <span className="block truncate text-[14.5px] font-bold">{current.title}</span>
          <span className="block truncate text-[12.5px] opacity-60">{current.artist}</span>
        </span>
        {state.isPlaying && (
          <span className="eq" aria-hidden="true"><span /><span /><span /><span /></span>
        )}
      </button>
      <button
        type="button" onClick={onToggle} aria-label={state.isPlaying ? "Pause" : "Play"}
        className="size-[50px] shrink-0 rounded-full text-white bg-gradient-to-br from-violet-500 to-fuchsia-500 flex items-center justify-center active:scale-90 transition-transform"
      >
        {state.isPlaying ? <Pause className="size-6 fill-current" /> : <Play className="size-6 fill-current ml-0.5" />}
      </button>
      <button type="button" onClick={onNext} aria-label="Next track" className="w-[46px] h-[50px] shrink-0 flex items-center justify-center active:scale-90 transition-transform">
        <SkipForward className="size-6 fill-current" />
      </button>
    </div>
  );
}

export function NowPlaying({
  state, open, liked, onClose, onToggle, onNext, onPrev, onSeek,
  onShuffle, onRepeat, onLike, onAddToPlaylist, onArtist,
}: {
  state: PlayerState;
  open: boolean;
  liked: boolean;
  onClose: () => void;
  onToggle: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (ratio: number) => void;
  onShuffle: () => void;
  onRepeat: () => void;
  onLike: () => void;
  onAddToPlaylist: () => void;
  onArtist: () => void;
}) {
  const { current } = state;
  const progressRef = useRef<HTMLDivElement>(null);
  const seeking = useRef(false);
  const swipeY = useRef<number | null>(null);
  const [coverReady, setCoverReady] = useState(false);

  // Preload the new cover; until it is ready show the bundled fallback,
  // never the previous track's artwork.
  useEffect(() => {
    setCoverReady(false);
    if (!current?.cover || current.cover === FALLBACK_COVER) { setCoverReady(true); return; }
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.onload = () => setCoverReady(true);
    img.onerror = () => setCoverReady(false);
    img.src = current.cover;
  }, [current?.id, current?.cover]);

  if (!current) return null;
  const coverSrc = coverReady ? current.cover : FALLBACK_COVER;
  const queueIndex = state.queue.findIndex((t) => t.id === current.id);
  const sourceLabel =
    current.source === "audius" ? "Full track · Audius"
    : current.source === "itunes" ? "30s preview · iTunes"
    : current.source === "file" ? "Your file · full track"
    : "Local file · full track";

  const seekFromEvent = (clientX: number) => {
    const el = progressRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    onSeek(Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)));
  };

  return (
    <section
      aria-label="Now playing"
      onTouchStart={(e) => { swipeY.current = (e.currentTarget.scrollTop === 0) ? e.touches[0].clientY : null; }}
      onTouchEnd={(e) => {
        if (swipeY.current !== null && e.changedTouches[0].clientY - swipeY.current > 90) onClose();
        swipeY.current = null;
      }}
      className={cn("player-card", open && "open", state.isPlaying && "is-playing", state.isBuffering && "is-buffering")}
    >
      <Cover key={`glow-${current.id}`} src={coverSrc} eager className="cover-glow" />
      <div className="relative flex items-center justify-between w-full max-w-[460px]">
        <button type="button" onClick={onClose} aria-label="Close now playing" className="lg:hidden size-11 rounded-full flex items-center justify-center opacity-70 hover:bg-white/8">
          <ChevronDown className="size-6" />
        </button>
        <span className="hidden lg:block w-11" />
        <p className="flex items-center gap-2 text-xs font-bold tracking-[2.2px] uppercase text-violet-300">
          <span className="status-dot" aria-hidden="true" /> Now Playing
        </p>
        <span className="w-11" />
      </div>

      <div className="cover-wrap">
        <span className="beat-ring ring-1" aria-hidden="true" />
        <span className="beat-ring ring-2" aria-hidden="true" />
        <Cover
          key={current.id}
          src={coverSrc}
          alt={`${current.title} cover`}
          eager
          className={cn("relative z-[2] size-full rounded-[28px] shadow-[0_30px_60px_rgba(0,0,0,.55)]", state.isPlaying && "beat", state.isBuffering && "opacity-55")}
        />
        {state.isBuffering && <div className="buffer-spinner" aria-hidden="true" />}
      </div>

      <div className="relative mt-6 text-center max-w-[460px] w-full">
        <h2 className="text-[22px] lg:text-[26px] font-extrabold leading-tight truncate">{current.title}</h2>
        <button type="button" onClick={onArtist} className="mt-1 text-[15px] opacity-65 hover:opacity-100 hover:underline underline-offset-4">
          {current.artist}
        </button>
        <p className="mt-2.5">
          <Badge variant={current.source === "itunes" ? "preview" : current.source === "audius" ? "full" : "local"} className="text-[10.5px] px-3 py-1 normal-case tracking-normal">
            {sourceLabel}
          </Badge>
        </p>
      </div>

      <div className={cn("np-eq", state.isPlaying && "on")} aria-hidden="true">
        {Array.from({ length: 14 }).map((_, i) => <span key={i} style={{ animationDelay: `${i * 70}ms` }} />)}
      </div>

      <div className="relative w-full max-w-[460px]">
        <div
          ref={progressRef}
          role="slider" aria-label="Seek" aria-valuemin={0} aria-valuemax={100}
          aria-valuenow={Math.round(state.progress)} tabIndex={0}
          className="progress"
          onPointerDown={(e) => { seeking.current = true; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); seekFromEvent(e.clientX); }}
          onPointerMove={(e) => { if (seeking.current) seekFromEvent(e.clientX); }}
          onPointerUp={() => { seeking.current = false; }}
          onPointerCancel={() => { seeking.current = false; }}
        >
          <div className="progress-fill" style={{ width: `${state.progress}%` }} />
          <div className="progress-thumb" style={{ left: `${state.progress}%` }} />
        </div>
        <div className="flex justify-between mt-2 text-[12.5px] opacity-60 tabular-nums">
          <span>{state.currentTime}</span>
          <span>{state.totalTime}</span>
        </div>
      </div>

      <div className="relative flex items-center justify-center gap-2 sm:gap-4 mt-3">
        <button type="button" onClick={onShuffle} aria-label="Shuffle" aria-pressed={state.shuffle}
          className={cn("size-11 rounded-full flex items-center justify-center opacity-60 hover:bg-white/8", state.shuffle && "opacity-100 text-violet-300 bg-violet-500/20")}>
          <Shuffle className="size-[22px]" />
        </button>
        <button type="button" onClick={onPrev} aria-label="Previous track" className="size-[52px] rounded-full flex items-center justify-center hover:bg-white/8 active:scale-90 transition-transform">
          <SkipBack className="size-7 fill-current" />
        </button>
        <button type="button" onClick={onToggle} aria-label={state.isPlaying ? "Pause" : "Play"}
          className={cn("play-btn", state.isPlaying && "playing-pulse")}>
          {state.isPlaying ? <Pause className="size-9 fill-current" /> : <Play className="size-9 fill-current ml-1" />}
        </button>
        <button type="button" onClick={onNext} aria-label="Next track" className="size-[52px] rounded-full flex items-center justify-center hover:bg-white/8 active:scale-90 transition-transform">
          <SkipForward className="size-7 fill-current" />
        </button>
        <button type="button" onClick={onRepeat} aria-label="Repeat track" aria-pressed={state.repeat}
          className={cn("relative size-11 rounded-full flex items-center justify-center opacity-60 hover:bg-white/8", state.repeat && "opacity-100 text-violet-300 bg-violet-500/20")}>
          <Repeat className="size-[22px]" />
          {state.repeat && <span className="absolute top-1 right-1 text-[9px] font-extrabold">1</span>}
        </button>
      </div>

      <div className="relative flex items-center justify-center gap-3 mt-5 flex-wrap">
        <Button variant="secondary" size="sm" onClick={onLike} aria-pressed={liked} className={cn(liked && "text-pink-400 border-pink-400/40")}>
          <Heart className={cn(liked && "fill-current")} /> {liked ? "Liked" : "Like"}
        </Button>
        <Button variant="secondary" size="sm" onClick={onAddToPlaylist}>
          <ListPlus /> Playlist
        </Button>
        {queueIndex >= 0 && (
          <span className="text-[12.5px] opacity-55">{queueIndex + 1} of {state.queue.length} in queue</span>
        )}
      </div>
    </section>
  );
}
