import { useEffect, useMemo, useState } from 'react';
import { Bookmark, Check, Play, X } from 'lucide-react';
import { Episode, SeriesItem } from '../types/sahar';
import {
  formatViews,
  getEpisodeKindLabel,
  padEpisodeNumber,
  safeMediaUrl,
  sortEpisodes,
} from '../lib/saharHelpers';

interface SeriesDetailModalProps {
  series: SeriesItem | null;
  inWatchlist: boolean;
  onClose: () => void;
  onToggleWatchlist: (seriesId: string) => void;
  onPlayEpisode: (series: SeriesItem, episode: Episode) => void;
}

type EpisodeFilter = 'all' | 'episode' | 'extras';

export function SeriesDetailModal({
  series,
  inWatchlist,
  onClose,
  onToggleWatchlist,
  onPlayEpisode,
}: SeriesDetailModalProps) {
  const [filter, setFilter] = useState<EpisodeFilter>('all');

  useEffect(() => {
    setFilter('all');
  }, [series?.id]);

  useEffect(() => {
    if (!series) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [series, onClose]);

  const sortedEpisodes = useMemo(
    () => (series ? sortEpisodes(series.episodes) : []),
    [series],
  );

  const regularCount = useMemo(
    () => sortedEpisodes.filter((e) => e.kind === 'episode').length,
    [sortedEpisodes],
  );
  const extrasCount = sortedEpisodes.length - regularCount;
  const hasMultipleGroups = regularCount > 0 && extrasCount > 0;

  const visibleEpisodes = useMemo(() => {
    if (filter === 'episode') return sortedEpisodes.filter((e) => e.kind === 'episode');
    if (filter === 'extras') return sortedEpisodes.filter((e) => e.kind !== 'episode');
    return sortedEpisodes;
  }, [sortedEpisodes, filter]);

  if (!series) return null;

  const banner = safeMediaUrl(series.bannerUrl || series.posterUrl);
  const firstEpisode =
    sortedEpisodes.find((e) => e.kind === 'episode') || sortedEpisodes[0] || null;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/88"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={series.title}
    >
      <div className="mx-auto min-h-full max-w-5xl px-3 py-5 sm:px-6 sm:py-10">
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#0d0918] shadow-2xl shadow-black/70 animate-sahar-modal"
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="absolute top-4 left-4 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-black/75 text-white hover:bg-black/95 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>

          {/* Cinematic Banner */}
          <div className="relative h-64 sm:h-[340px] w-full overflow-hidden bg-[#06040d]">
            {banner && (
              <img
                src={banner}
                alt={series.title}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#0d0918] via-[#0d0918]/45 to-transparent" />
            <div className="absolute right-0 bottom-0 left-0 p-6 sm:p-9">
              <div className="flex flex-wrap items-center gap-2 text-xs text-white/75">
                <span>{series.genre}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{series.year}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-[#d8b4ff]">{series.rating} / 10</span>
                <span aria-hidden="true">·</span>
                <span>{series.status}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{formatViews(series.views)} مشاهدة</span>
              </div>
              <h2 className="mt-2 text-3xl sm:text-4xl font-bold text-white [text-wrap:balance]">
                {series.title}
              </h2>
              {series.tagline && (
                <p className="mt-1.5 max-w-2xl text-sm text-white/75">{series.tagline}</p>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-3">
                {firstEpisode && (
                  <button
                    type="button"
                    onClick={() => onPlayEpisode(series, firstEpisode)}
                    className="inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-l from-[#7a22e0] to-[#9b45f5] px-6 text-sm font-semibold text-white shadow-lg shadow-[#7a22e0]/35 hover:brightness-110 active:scale-[0.98] transition-all"
                  >
                    <Play className="h-4 w-4 fill-white" />
                    <span>
                      {firstEpisode.kind === 'episode'
                        ? `شاهد الحلقة ${firstEpisode.number}`
                        : 'شاهد الآن'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onToggleWatchlist(series.id)}
                  className={`inline-flex h-11 items-center gap-2 rounded-xl border px-5 text-sm font-medium transition-colors ${
                    inWatchlist
                      ? 'border-[#b56bff]/55 bg-[#7a22e0]/20 text-white'
                      : 'border-white/15 bg-white/[0.06] text-white hover:bg-white/[0.12]'
                  }`}
                >
                  {inWatchlist ? <Check className="h-4 w-4 text-[#d6adff]" /> : <Bookmark className="h-4 w-4" />}
                  <span>{inWatchlist ? 'في قائمتي' : 'أضف لقائمتي'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Body: Synopsis + Cast + Episodes */}
          <div className="space-y-8 p-6 sm:p-9">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
              <div className="md:col-span-8">
                <h3 className="text-sm font-semibold text-[#cba1ff]">عن المسلسل</h3>
                <p className="mt-2 text-sm leading-relaxed text-white/80">
                  {series.synopsis || 'لا توجد نبذة مضافة بعد.'}
                </p>
              </div>
              {series.cast.length > 0 && (
                <div className="md:col-span-4">
                  <h3 className="text-sm font-semibold text-[#cba1ff]">البطولة</h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/75">
                    {series.cast.join(' · ')}
                  </p>
                </div>
              )}
            </div>

            <div className="border-t border-white/[0.08] pt-6">
              <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h3 className="text-base font-bold text-white">
                  {hasMultipleGroups ? 'الحلقات والمقاطع' : regularCount > 0 ? 'الحلقات' : 'المقاطع والإعلانات'}{' '}
                  <span className="font-mono tabular-nums text-white/50 text-sm">
                    ({visibleEpisodes.length})
                  </span>
                </h3>

                {hasMultipleGroups && (
                  <div
                    role="tablist"
                    aria-label="تصفية الحلقات والمقاطع"
                    className="inline-flex self-start rounded-xl border border-white/[0.09] bg-white/[0.03] p-1 text-xs"
                  >
                    {(
                      [
                        { id: 'all', label: `الكل (${sortedEpisodes.length})` },
                        { id: 'episode', label: `الحلقات (${regularCount})` },
                        { id: 'extras', label: `المقاطع والإعلانات (${extrasCount})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={filter === tab.id}
                        onClick={() => setFilter(tab.id)}
                        className={`rounded-lg px-3 py-1.5 font-medium transition-colors whitespace-nowrap ${
                          filter === tab.id
                            ? 'bg-[#7a22e0] text-white'
                            : 'text-white/65 hover:text-white'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {visibleEpisodes.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-white/12 py-10 text-center text-sm text-white/55">
                  سيتم إضافة الحلقات والمقاطع قريباً.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {visibleEpisodes.map((ep) => {
                    const thumb = safeMediaUrl(ep.thumbnailUrl || series.bannerUrl || series.posterUrl);
                    const kindLabel = getEpisodeKindLabel(ep.kind);
                    return (
                      <button
                        key={ep.id}
                        type="button"
                        onClick={() => onPlayEpisode(series, ep)}
                        className="group flex w-full items-center gap-3 sm:gap-4 rounded-2xl border border-white/[0.07] bg-white/[0.02] p-2.5 sm:p-3 text-right hover:border-[#b56bff]/45 hover:bg-white/[0.05] transition-all"
                      >
                        <div className="hidden sm:flex w-8 shrink-0 items-center justify-center font-mono text-sm font-semibold tabular-nums text-white/40 group-hover:text-[#cba1ff] transition-colors">
                          {padEpisodeNumber(ep.number)}
                        </div>

                        <div className="relative h-18 w-30 sm:h-20 sm:w-36 shrink-0 overflow-hidden rounded-xl bg-[#161026]">
                          {thumb && (
                            <img
                              src={thumb}
                              alt={ep.title}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.04]"
                            />
                          )}
                          <div className="absolute inset-0 flex items-center justify-center bg-black/35 group-hover:bg-black/20 transition-colors">
                            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#7a22e0]/90 text-white">
                              <Play className="h-3.5 w-3.5 fill-white mr-[-1px]" />
                            </span>
                          </div>
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-xs text-white/55">
                            <span className="text-[#cba1ff] font-medium">
                              {kindLabel} {ep.number}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{ep.duration}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{formatViews(ep.views)}</span>
                          </div>
                          <h4 className="mt-1 truncate text-sm sm:text-base font-semibold text-white">
                            {ep.title}
                          </h4>
                          {ep.description && (
                            <p className="mt-1 line-clamp-2 text-xs text-white/60 leading-relaxed">
                              {ep.description}
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

