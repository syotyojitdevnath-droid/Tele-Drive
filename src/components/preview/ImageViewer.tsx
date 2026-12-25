/**
 * ImageViewer - the fast, single-click image lightbox.
 *
 * Why it is quick:
 *  - opens instantly with the already-loaded grid thumbnail (blurred) while the full image downloads
 *  - fetched images live in an in-memory LRU cache, so re-opening / flipping back is instant
 *  - the next and previous images are prefetched in the background
 *  - leaving an image aborts its in-flight download
 *
 * Gestures: swipe or ←/→ to browse, pinch / wheel / double-tap to zoom, drag to pan,
 * swipe down or Esc to close, tap to hide the controls.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Loader2, RotateCw, X, ZoomIn, ZoomOut, ImageOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useFileStore } from "@/stores/fileStore";
import { useUIStore } from "@/stores/uiStore";
import { imageSequence } from "@/lib/files/folderCounts";
import type { TeleFile } from "@/lib/types";
import { downloadFileToBuffer } from "@/lib/telegram/downloader";
import { getCachedThumbnailUrl } from "@/lib/files/thumbnails";
import { isCachedOffline, readOfflineCache } from "@/lib/storage/offlineStorage";
import {
  getCachedImageUrl,
  imageBlobMime,
  isCachedImageUrl,
  pinImageUrl,
  prefetchImage,
  putCachedImage,
} from "@/lib/preview/imageCache";

interface Props {
  file: TeleFile;
  onClose: () => void;
  /** Called with the newly selected image when the user browses. */
  onFileUpdate: (file: TeleFile) => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 8;
const DOUBLE_TAP_ZOOM = 2.5;

interface View {
  zoom: number;
  x: number;
  y: number;
}

const glassBtn =
  "h-10 w-10 shrink-0 rounded-full flex items-center justify-center bg-black/45 hover:bg-black/65 active:scale-95 text-white backdrop-blur-md border border-white/10 transition cursor-pointer";

export default function ImageViewer({ file, onClose, onFileUpdate }: Props) {
  const { t } = useTranslation("preview");
  const allFiles = useFileStore((s) => s.files);
  const sortBy = useUIStore((s) => s.sortBy);

  const [url, setUrl] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [rotation, setRotation] = useState(0);
  const [chrome, setChrome] = useState(true);
  const [view, setView] = useState<View>({ zoom: 1, x: 0, y: 0 });
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);

  const viewRef = useRef<View>(view);
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({
    mode: "none" as "none" | "pan" | "swipe" | "pinch",
    startX: 0,
    startY: 0,
    startView: { zoom: 1, x: 0, y: 0 } as View,
    startDist: 1,
    moved: false,
  });
  const lastTap = useRef({ t: 0, x: 0, y: 0 });
  const tapTimer = useRef<number | null>(null);
  const openedAt = useRef(Date.now());

  // ── Siblings (same folder, same images) ───────────────────────────────────
  const siblings = useMemo(
    () =>
      imageSequence(
        allFiles,
        file.folderPath,
        { trashed: !!file.trashed, archived: !!file.archived },
        sortBy,
      ),
    [allFiles, file.folderPath, file.trashed, file.archived, sortBy],
  );
  const index = siblings.findIndex((f) => f.id === file.id);
  const count = siblings.length;

  const go = useCallback(
    (delta: number) => {
      if (count < 2 || index < 0) return;
      const next = siblings[(index + delta + count) % count];
      if (next) onFileUpdate(next);
    },
    [siblings, index, count, onFileUpdate]
  );

  // ── View helpers ──────────────────────────────────────────────────────────
  const clampView = useCallback(
    (v: View): View => {
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom));
      const img = imgRef.current;
      const box = containerRef.current;
      if (!img || !box || zoom <= MIN_ZOOM + 0.001) return { zoom: Math.max(zoom, MIN_ZOOM), x: 0, y: 0 };
      const sideways = rotation % 180 !== 0;
      const w = sideways ? img.offsetHeight : img.offsetWidth;
      const h = sideways ? img.offsetWidth : img.offsetHeight;
      const maxX = Math.max(0, (w * zoom - box.clientWidth) / 2);
      const maxY = Math.max(0, (h * zoom - box.clientHeight) / 2);
      return { zoom, x: Math.min(maxX, Math.max(-maxX, v.x)), y: Math.min(maxY, Math.max(-maxY, v.y)) };
    },
    [rotation]
  );

  const applyView = useCallback(
    (v: View) => {
      const next = clampView(v);
      viewRef.current = next;
      setView(next);
    },
    [clampView]
  );

  const zoomAt = useCallback(
    (newZoom: number, clientX: number, clientY: number) => {
      const box = containerRef.current;
      const cur = viewRef.current;
      if (!box) return applyView({ ...cur, zoom: newZoom });
      const rect = box.getBoundingClientRect();
      const cx = clientX - rect.left - rect.width / 2;
      const cy = clientY - rect.top - rect.height / 2;
      const ratio = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, newZoom)) / cur.zoom;
      applyView({ zoom: cur.zoom * ratio, x: cx - (cx - cur.x) * ratio, y: cy - (cy - cur.y) * ratio });
    },
    [applyView]
  );

  const zoomBy = useCallback(
    (factor: number) => {
      const box = containerRef.current;
      const rect = box?.getBoundingClientRect();
      zoomAt(viewRef.current.zoom * factor, (rect?.left ?? 0) + (rect?.width ?? 0) / 2, (rect?.top ?? 0) + (rect?.height ?? 0) / 2);
    },
    [zoomAt]
  );

  // ── Load the image (cache first, thumbnail placeholder, abortable download) ─
  useEffect(() => {
    applyView({ zoom: 1, x: 0, y: 0 });
    setRotation(0);
    setDrag(null);
    setError(null);
    setProgress(0);

    const hit = getCachedImageUrl(file);
    if (hit) {
      pinImageUrl(hit);
      setUrl(hit);
      return;
    }
    setUrl(null);
    setReady(false);

    const controller = new AbortController();
    void (async () => {
      try {
        let buffer: Uint8Array;
        if (file.offline && (await isCachedOffline(file.id))) {
          buffer = await readOfflineCache(file.id);
        } else {
          buffer = await downloadFileToBuffer(
            file.channelId,
            file.messageId,
            (p) => !controller.signal.aborted && setProgress(p),
            controller.signal,
            { segments: file.segments, enc: file.enc, plainSize: file.enc?.plainSize ?? file.size }
          );
        }
        if (controller.signal.aborted) return;
        const readyUrl = putCachedImage(file, new Blob([buffer as any], { type: imageBlobMime(file) }));
        pinImageUrl(readyUrl);
        setUrl(readyUrl);
      } catch (err) {
        if (controller.signal.aborted || (err as Error)?.name === "AbortError") return;
        setError((err as Error)?.message || t("viewer.loadFailed"));
      }
    })();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id]);

  // Revoke object URLs that the cache does not own (very large images).
  useEffect(
    () => () => {
      if (url && url.startsWith("blob:") && !isCachedImageUrl(url)) URL.revokeObjectURL(url);
    },
    [url]
  );
  useEffect(
    () => () => {
      pinImageUrl(null);
      if (tapTimer.current) window.clearTimeout(tapTimer.current);
    },
    []
  );

  // Warm the cache for neighbours once this image is on screen.
  useEffect(() => {
    if (!ready || count < 2 || index < 0) return;
    const targets = [1, -1, 2].map((d) => siblings[(index + d + count) % count]).filter((f) => f && f.id !== file.id);
    const timer = window.setTimeout(() => targets.forEach(prefetchImage), 100);
    return () => window.clearTimeout(timer);
  }, [ready, index, count, siblings, file.id]);

  // ── Keyboard ──────────────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      switch (e.key) {
        case "Escape":
          e.preventDefault();
          onClose();
          break;
        case "ArrowRight":
          e.preventDefault();
          go(1);
          break;
        case "ArrowLeft":
          e.preventDefault();
          go(-1);
          break;
        case "+":
        case "=":
          zoomBy(1.4);
          break;
        case "-":
          zoomBy(1 / 1.4);
          break;
        case "0":
          applyView({ zoom: 1, x: 0, y: 0 });
          break;
        case "r":
        case "R":
          setRotation((r) => (r + 90) % 360);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, go, zoomBy, applyView]);

  // ── Pointer gestures ──────────────────────────────────────────────────────
  const dist = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) || 1 : 1;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (pointers.current.size === 2) {
      g.mode = "pinch";
      g.startDist = dist();
      g.startView = viewRef.current;
      g.moved = true;
    } else {
      g.mode = viewRef.current.zoom > 1.01 ? "pan" : "swipe";
      g.startX = e.clientX;
      g.startY = e.clientY;
      g.startView = viewRef.current;
      g.moved = false;
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (g.mode === "pinch" && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      zoomAt(g.startView.zoom * (dist() / g.startDist), (a.x + b.x) / 2, (a.y + b.y) / 2);
      return;
    }
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) g.moved = true;
    if (g.mode === "pan") {
      applyView({ zoom: g.startView.zoom, x: g.startView.x + dx, y: g.startView.y + dy });
    } else if (g.mode === "swipe" && g.moved) {
      setDrag({ x: dx, y: Math.max(0, dy) });
    }
  };

  const handleTap = (x: number, y: number) => {
    const now = Date.now();
    // Ignore the tail of the click that opened the viewer (e.g. a double-click on the thumbnail).
    if (now - openedAt.current < 450) return;
    const last = lastTap.current;
    if (now - last.t < 300 && Math.hypot(x - last.x, y - last.y) < 32) {
      if (tapTimer.current) window.clearTimeout(tapTimer.current);
      lastTap.current = { t: 0, x: 0, y: 0 };
      if (viewRef.current.zoom > 1.01) applyView({ zoom: 1, x: 0, y: 0 });
      else zoomAt(DOUBLE_TAP_ZOOM, x, y);
      return;
    }
    lastTap.current = { t: now, x, y };
    if (tapTimer.current) window.clearTimeout(tapTimer.current);
    tapTimer.current = window.setTimeout(() => setChrome((c) => !c), 280);
  };

  const endPointer = (e: React.PointerEvent, cancelled = false) => {
    if (!pointers.current.delete(e.pointerId)) return;
    const g = gesture.current;
    if (pointers.current.size > 0) {
      // Pinch ended with one finger still down: continue as a pan from here.
      const [p] = [...pointers.current.values()];
      g.mode = viewRef.current.zoom > 1.01 ? "pan" : "none";
      g.startX = p.x;
      g.startY = p.y;
      g.startView = viewRef.current;
      return;
    }
    const wasSwipe = g.mode === "swipe";
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    const moved = g.moved;
    g.mode = "none";
    setDrag(null);
    if (viewRef.current.zoom <= 1.02 && viewRef.current.zoom !== 1) applyView({ zoom: 1, x: 0, y: 0 });
    if (cancelled) return;
    if (wasSwipe && moved) {
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.2) go(dx < 0 ? 1 : -1);
      else if (dy > 120 && dy > Math.abs(dx)) onClose();
    } else if (!moved) {
      handleTap(e.clientX, e.clientY);
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    zoomAt(viewRef.current.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY);
  };

  const download = () => window.dispatchEvent(new CustomEvent("teledrive-download-file", { detail: file }));

  const thumb = getCachedThumbnailUrl(file);
  const dragging = drag !== null;
  const closeFade = drag ? Math.max(0.35, 1 - drag.y / 400) : 1;
  const imgTransform = `translate3d(${view.x + (drag?.x ?? 0)}px, ${view.y + (drag?.y ?? 0)}px, 0) scale(${view.zoom}) rotate(${rotation}deg)`;
  const imgStyle: React.CSSProperties = {
    transform: imgTransform,
    transition: dragging || pointers.current.size > 0 ? "none" : "transform 220ms cubic-bezier(0.16, 1, 0.3, 1)",
    willChange: "transform",
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col bg-black/95 text-white select-none animate-in fade-in duration-150"
      style={{ backgroundColor: `rgba(0,0,0,${0.95 * closeFade})` }}
      role="dialog"
      aria-modal="true"
      aria-label={file.name}
    >
      {/* Image stage */}
      <div
        ref={containerRef}
        className="absolute inset-0 flex items-center justify-center overflow-hidden"
        style={{ touchAction: "none", cursor: view.zoom > 1.01 ? "grab" : "default" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endPointer(e)}
        onPointerCancel={(e) => endPointer(e, true)}
        onWheel={onWheel}
      >
        {/* Instant placeholder while the full image loads */}
        {thumb && !ready && !error && (
          <img
            src={thumb}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="absolute max-w-full max-h-full object-contain blur-[6px] scale-[1.02] opacity-90 pointer-events-none"
          />
        )}

        {url && !error && (
          <img
            key={file.id}
            ref={imgRef}
            src={url}
            alt={file.name}
            draggable={false}
            decoding="async"
            fetchPriority="high"
            onLoad={() => setReady(true)}
            onError={() => setError(t("viewer.displayFailed"))}
            className="max-w-full max-h-full object-contain pointer-events-none"
            style={{ ...imgStyle, opacity: ready ? 1 : 0, transitionProperty: "transform, opacity" }}
          />
        )}

        {error && (
          <div className="flex flex-col items-center gap-3 px-6 text-center">
            <ImageOff className="h-10 w-10 text-white/60" />
            <p className="text-sm text-white/80 max-w-xs">{error}</p>
            <button type="button" onClick={download} className="px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 text-xs font-medium cursor-pointer">
              {t("viewer.downloadInstead")}
            </button>
          </div>
        )}
      </div>

      {/* Download progress */}
      {!url && !error && (
        <>
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-white/10 z-20">
            <div className="h-full bg-white/80 transition-[width] duration-150" style={{ width: `${Math.max(progress, 5)}%` }} />
          </div>
          <div className="absolute bottom-[max(2rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/10 text-xs">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {Math.round(progress)}%
          </div>
        </>
      )}

      {/* Top bar */}
      <div
        className={`absolute top-0 inset-x-0 z-30 flex items-center gap-3 px-3 sm:px-5 pb-6 pt-[max(0.75rem,env(safe-area-inset-top))] bg-gradient-to-b from-black/70 to-transparent transition-opacity duration-200 ${
          chrome ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button type="button" aria-label={t("viewer.close")} onClick={onClose} className={glassBtn}>
          <X className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{file.name}</div>
          {count > 1 && index >= 0 && (
            <div className="text-[0.6875rem] text-white/60 font-mono">
              {index + 1} / {count} {t("viewer.images", { defaultValue: "images" })}
            </div>
          )}
        </div>
        <button type="button" aria-label={t("viewer.zoomOut")} onClick={() => zoomBy(1 / 1.4)} className={`${glassBtn} hidden sm:flex`}>
          <ZoomOut className="h-4.5 w-4.5" />
        </button>
        <button type="button" aria-label={t("viewer.zoomIn")} onClick={() => zoomBy(1.4)} className={`${glassBtn} hidden sm:flex`}>
          <ZoomIn className="h-4.5 w-4.5" />
        </button>
        <button type="button" aria-label={t("viewer.rotate")} onClick={() => setRotation((r) => (r + 90) % 360)} className={glassBtn}>
          <RotateCw className="h-4.5 w-4.5" />
        </button>
        <button type="button" aria-label={t("viewer.download")} onClick={download} className={glassBtn}>
          <Download className="h-4.5 w-4.5" />
        </button>
      </div>

      {/* Previous / next (desktop) */}
      {count > 1 && index >= 0 && (
        <>
          <button
            type="button"
            aria-label={t("viewer.previous")}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => go(-1)}
            className={`${glassBtn} !h-12 !w-12 hidden md:flex absolute left-4 top-1/2 -translate-y-1/2 z-30 transition-opacity ${chrome ? "opacity-100" : "opacity-0 pointer-events-none"}`}
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
          <button
            type="button"
            aria-label={t("viewer.next")}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => go(1)}
            className={`${glassBtn} !h-12 !w-12 hidden md:flex absolute right-4 top-1/2 -translate-y-1/2 z-30 transition-opacity ${chrome ? "opacity-100" : "opacity-0 pointer-events-none"}`}
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        </>
      )}
    </div>
  );
}
