import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ListVideo,
  Loader2,
  Play,
  RotateCcw,
  RotateCw,
  X,
} from 'lucide-react';
import { Episode, SeriesItem } from '../types/sahar';
import {
  getEpisodeKindLabel,
  padEpisodeNumber,
  resolveVideoSource,
  safeMediaUrl,
  sortEpisodes,
} from '../lib/saharHelpers';

interface VideoPlayerModalProps {
  series: SeriesItem | null;
  episode: Episode | null;
  onClose: () => void;
  onSelectEpisode: (ep: Episode) => void;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 2] as const;

export function VideoPlayerModal({
  series,
  episode,
  onClose,
  onSelectEpisode,
}: VideoPlayerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const autoRetriedRef = useRef(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [showEpisodeList, setShowEpisodeList] = useState(false);
  const hasError = Boolean(errorMessage);

  const sortedEpisodes = useMemo(
    () => (series ? sortEpisodes(series.episodes) : []),
    [series],
  );

  const currentIdx = useMemo(
    () => (episode ? sortedEpisodes.findIndex((e) => e.id === episode.id) : -1),
    [sortedEpisodes, episode],
  );

  const prevEpisode = currentIdx > 0 ? sortedEpisodes[currentIdx - 1] : null;
  const nextEpisode =
    currentIdx >= 0 && currentIdx < sortedEpisodes.length - 1
      ? sortedEpisodes[currentIdx + 1]
      : null;

  useEffect(() => {
    autoRetriedRef.current = false;
    setErrorMessage(null);
    setIsBuffering(false);
    setReloadNonce(0);
  }, [episode?.id]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, episode?.id, reloadNonce]);

  const seekBy = useCallback((deltaSeconds: number) => {
    const v = videoRef.current;
    if (!v || !Number.isFinite(v.duration)) return;
    v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + deltaSeconds));
  }, []);

  const handleRetry = useCallback(() => {
    setErrorMessage(null);
    setIsBuffering(true);
    setReloadNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!episode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'button') {
        return;
      }
      const v = videoRef.current;
      if (!v) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekBy(10);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key === ' ') {
        e.preventDefault();
        if (v.paused) {
          void v.play().catch(() => {});
        } else {
          v.pause();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [episode, onClose, seekBy]);

  if (!series || !episode) return null;

  const source = resolveVideoSource(episode.videoUrl);
  const embedUrl = source.kind === 'embed' ? source.url : null;
  const cleanUrl = source.kind === 'direct' ? source.url : '';
  const thumb = safeMediaUrl(episode.thumbnailUrl || series.bannerUrl || series.posterUrl);
  const kindLabel = getEpisodeKindLabel(episode.kind);
  const isDirectVideo = source.kind === 'direct';

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#040208]/96 p-2 sm:p-5 overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={episode.title}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-6xl overflow-hidden rounded-3xl border border-white/10 bg-[#0b0714] shadow-2xl shadow-black/80 animate-sahar-modal my-auto"
      >
        {/* Top bar */}
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-4 sm:px-5 py-3">
          <div className="min-w-0">
            <p className="truncate text-xs text-[#c79aff]">
              {series.title} · {kindLabel} {episode.number}
              {episode.duration ? ` · ${episode.duration}` : ''}
            </p>
            <h2 className="truncate text-sm sm:text-base font-bold text-white">
              {episode.title}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {sortedEpisodes.length > 1 && (
              <button
                type="button"
                onClick={() => setShowEpisodeList((v) => !v)}
                aria-expanded={showEpisodeList}
                className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors ${
                  showEpisodeList
                    ? 'border-[#b56bff]/55 bg-[#7a22e0]/25 text-white'
                    : 'border-white/12 bg-white/[0.05] text-white/85 hover:bg-white/[0.12]'
                }`}
              >
                <ListVideo className="h-4 w-4" />
                <span className="hidden sm:inline">الحلقات ({sortedEpisodes.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق المشغل"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-white hover:bg-white/[0.14] transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Main stage + optional ordered episode drawer */}
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className={showEpisodeList ? 'lg:col-span-8' : 'lg:col-span-12'}>
            <div className="relative aspect-video w-full bg-black">
              {embedUrl ? (
                <iframe
                  src={embedUrl}
                  title={episode.title}
                  className="h-full w-full"
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                />
              ) : isDirectVideo ? (
                <>
                  <video
                    ref={videoRef}
                    key={`${cleanUrl}:${reloadNonce}`}
                    src={cleanUrl}
                    poster={thumb || undefined}
                    controls
                    autoPlay
                    playsInline
                    preload="metadata"
                    onLoadStart={() => setIsBuffering(true)}
                    onLoadedMetadata={() => setIsBuffering(false)}
                    onLoadedData={() => setIsBuffering(false)}
                    onWaiting={() => setIsBuffering(true)}
                    onCanPlay={() => setIsBuffering(false)}
                    onPause={() => setIsBuffering(false)}
                    onSuspend={() => setIsBuffering(false)}
                    onPlaying={() => {
                      setIsBuffering(false);
                      setErrorMessage(null);
                    }}
                    onError={(e) => {
                      const code = e.currentTarget.error?.code;
                      setIsBuffering(false);
                      if (code === 2 && !autoRetriedRef.current) {
                        autoRetriedRef.current = true;
                        setIsBuffering(true);
                        setTimeout(() => setReloadNonce((n) => n + 1), 600);
                        return;
                      }
                      if (code === 2) {
                        setErrorMessage('انقطع الاتصال أثناء تحميل الفيديو. تأكد من الإنترنت ثم اضغط إعادة المحاولة.');
                      } else if (code === 3) {
                        setErrorMessage('حدث خطأ في فك ترميز الفيديو. يُفضّل استخدام صيغة MP4 (H.264 / AAC).');
                      } else if (code === 4) {
                        setErrorMessage('تعذّر الوصول إلى ملف الفيديو أو صيغته غير مدعومة في هذا المتصفح.');
                      } else {
                        setErrorMessage('تعذّر تشغيل ملف الفيديو حالياً. اضغط إعادة المحاولة.');
                      }
                    }}
                    onEnded={() => {
                      setIsBuffering(false);
                      if (nextEpisode) onSelectEpisode(nextEpisode);
                    }}
                    className="h-full w-full bg-black object-contain"
                  />

                  {isBuffering && !hasError && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
                      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-black/75">
                        <Loader2 className="h-6 w-6 animate-spin text-[#c79aff]" />
                      </div>
                    </div>
                  )}

                  {hasError && (
                    <div className="absolute inset-0 flex items-center justify-center bg-[#06040d]/95 p-6 text-center">
                      <div className="max-w-md space-y-3">
                        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-rose-400/40 bg-rose-500/15">
                          <AlertCircle className="h-6 w-6 text-rose-300" />
                        </div>
                        <p className="text-sm font-bold text-white">تعذّر تشغيل ملف الفيديو</p>
                        <p className="text-xs leading-relaxed text-white/65">
                          {errorMessage}
                        </p>
                        <button
                          type="button"
                          onClick={handleRetry}
                          className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#7a22e0] px-5 text-xs font-semibold text-white hover:bg-[#8c32f0] transition-colors"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>إعادة المحاولة</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
                  {thumb && (
                    <img
                      src={thumb}
                      alt={episode.title}
                      className="absolute inset-0 h-full w-full object-cover opacity-35 blur-xs"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/55 to-black/70" />
                  <div className="relative z-10 max-w-md px-6 text-center">
                    <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-[#b56bff]/40 bg-[#7a22e0]/20">
                      <Play className="h-6 w-6 text-[#d9b5ff]" />
                    </div>
                    <p className="text-base font-bold text-white">{episode.title}</p>
                    <p className="mt-2 text-xs leading-relaxed text-white/70">
                      معاينة سينمائية — لم يتم ربط ملف الفيديو لهذه الحلقة بعد. عند إضافة فيديو MP4 أو رابط YouTube سيبدأ التشغيل مباشرة هنا.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Footer controls & episode navigation */}
            <div className="flex flex-col gap-3 border-t border-white/[0.06] px-4 sm:px-5 py-3.5">
              {isDirectVideo && !hasError && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => seekBy(-10)}
                      aria-label="رجوع 10 ثوانٍ"
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-xs text-white/85 hover:bg-white/[0.1] transition-colors"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span className="font-mono tabular-nums">-10ث</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => seekBy(10)}
                      aria-label="تقديم 10 ثوانٍ"
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-xs text-white/85 hover:bg-white/[0.1] transition-colors"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                      <span className="font-mono tabular-nums">+10ث</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-white/50 ml-1">السرعة</span>
                    {SPEED_OPTIONS.map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => setPlaybackRate(rate)}
                        className={`h-7 rounded-lg px-2 font-mono text-[11px] tabular-nums transition-colors ${
                          playbackRate === rate
                            ? 'bg-[#7a22e0] text-white font-semibold'
                            : 'bg-white/[0.04] text-white/65 hover:text-white hover:bg-white/[0.09]'
                        }`}
                      >
                        {rate}x
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-white/65 line-clamp-2 max-w-xl">
                  {episode.description || series.tagline}
                </p>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {prevEpisode && (
                    <button
                      type="button"
                      onClick={() => onSelectEpisode(prevEpisode)}
                      className="inline-flex h-9 items-center gap-1 rounded-xl border border-white/12 bg-white/[0.05] px-3.5 text-xs font-medium text-white hover:bg-white/[0.12] transition-colors whitespace-nowrap"
                    >
                      <ChevronRight className="h-4 w-4" />
                      <span>السابق</span>
                    </button>
                  )}
                  {nextEpisode && (
                    <button
                      type="button"
                      onClick={() => onSelectEpisode(nextEpisode)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#7a22e0] px-4 text-xs font-semibold text-white hover:bg-[#8c32f0] transition-colors whitespace-nowrap"
                    >
                      <span>التالي: {nextEpisode.title}</span>
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Toggleable ordered episode switcher */}
          {showEpisodeList && sortedEpisodes.length > 1 && (
            <aside className="lg:col-span-4 border-t lg:border-t-0 lg:border-r border-white/[0.08] bg-[#080510] flex flex-col max-h-72 lg:max-h-[540px]">
              <div className="border-b border-white/[0.07] px-4 py-3 text-xs font-semibold text-[#cba1ff]">
                قائمة الحلقات بالترتيب ({sortedEpisodes.length})
              </div>
              <div className="overflow-y-auto p-2 space-y-1.5">
                {sortedEpisodes.map((ep) => {
                  const isActive = ep.id === episode.id;
                  const epKind = getEpisodeKindLabel(ep.kind);
                  return (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => onSelectEpisode(ep)}
                      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-right transition-colors ${
                        isActive
                          ? 'bg-[#7a22e0]/25 border border-[#b56bff]/45 text-white'
                          : 'border border-transparent bg-white/[0.02] text-white/80 hover:bg-white/[0.06]'
                      }`}
                    >
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-xs tabular-nums ${
                          isActive
                            ? 'bg-[#7a22e0] text-white font-bold'
                            : 'bg-white/[0.06] text-white/60'
                        }`}
                      >
                        {padEpisodeNumber(ep.number)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold">{ep.title}</p>
                        <p className="mt-0.5 text-[11px] text-white/50">
                          {epKind} {ep.number}
                          {ep.duration ? ` · ${ep.duration}` : ''}
                        </p>
                      </div>
                      {isActive && <Play className="h-3.5 w-3.5 shrink-0 fill-[#d9b5ff] text-[#d9b5ff]" />}
                    </button>
                  );
                })}
              </div>
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}

