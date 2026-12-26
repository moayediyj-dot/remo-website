import { memo } from 'react';
import { Bookmark, Play } from 'lucide-react';
import { SeriesItem } from '../types/sahar';
import { safeMediaUrl } from '../lib/saharHelpers';

interface SeriesCardProps {
  series: SeriesItem;
  inWatchlist: boolean;
  onOpen: (series: SeriesItem) => void;
  onToggleWatchlist: (seriesId: string) => void;
  index?: number;
}

function SeriesCardBase({
  series,
  inWatchlist,
  onOpen,
  onToggleWatchlist,
}: SeriesCardProps) {
  const poster = safeMediaUrl(series.posterUrl || series.bannerUrl);

  return (
    <article className="group" style={{ contain: 'layout style' }}>
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpen(series)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpen(series);
          }
        }}
        className="relative aspect-[3/4] w-full cursor-pointer overflow-hidden rounded-2xl border border-white/[0.08] bg-[#100b1d] transition-colors duration-200 group-hover:border-[#b56bff]/55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b56bff]"
      >
        {poster ? (
          <img
            src={poster}
            alt={series.title}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#211042] to-[#080512] p-5 text-center">
            <span className="text-lg font-bold text-white">{series.title}</span>
          </div>
        )}

        {/* Measured cinema scrim */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06040d]/95 via-[#06040d]/25 to-transparent" />

        {/* Play circle affordance on hover (no expensive backdrop-blur) */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#7a22e0]/95 text-white shadow-lg shadow-black/45">
            <Play className="h-5 w-5 fill-white mr-[-2px]" />
          </span>
        </div>

        {/* Watchlist quick toggle (no expensive backdrop-blur) */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleWatchlist(series.id);
          }}
          aria-label={inWatchlist ? 'إزالة من قائمتي' : 'إضافة إلى قائمتي'}
          className={`absolute top-3 left-3 flex h-9 w-9 items-center justify-center rounded-xl transition-opacity duration-150 active:scale-95 ${
            inWatchlist
              ? 'bg-[#7a22e0] text-white opacity-100'
              : 'bg-[#090612]/80 text-white/90 opacity-0 group-hover:opacity-100 hover:bg-[#7a22e0]'
          }`}
        >
          <Bookmark className={`h-4 w-4 ${inWatchlist ? 'fill-white' : ''}`} />
        </button>

        {/* Bottom clean unboxed title & metadata */}
        <div className="absolute right-0 bottom-0 left-0 p-4">
          <h3 className="truncate text-[15px] font-bold text-white leading-snug">
            {series.title}
          </h3>
          <p className="mt-1 flex items-center gap-1.5 text-[11.5px] text-white/70 truncate">
            <span>{series.genre}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{series.year}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-[#d6adff]">{series.rating}</span>
          </p>
        </div>
      </div>
    </article>
  );
}

export const SeriesCard = memo(SeriesCardBase);

