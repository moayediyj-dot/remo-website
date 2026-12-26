const DIACRITICS = /[\u064B-\u065F\u0670\u0640]/g;

export function normalizeArabic(text: string): string {
  return text
    .toLowerCase()
    .replace(DIACRITICS, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesSearch(query: string, fields: (string | undefined)[]): boolean {
  const q = normalizeArabic(query);
  if (!q) return true;
  const hay = normalizeArabic(fields.filter(Boolean).join(' '));
  return q.split(' ').every((tok) => hay.includes(tok));
}

export function formatViews(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}م`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}ألف`;
  return String(n);
}

export function safeMediaUrl(raw?: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/src/assets/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

/** Strict allowlist extraction for YouTube embed URLs. Returns null for non-YouTube URLs. */
export function getYouTubeEmbedUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    let videoId = '';
    if (host === 'youtu.be') {
      videoId = u.pathname.replace('/', '').split('/')[0];
    } else if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (u.pathname.startsWith('/watch')) {
        videoId = u.searchParams.get('v') || '';
      } else if (u.pathname.startsWith('/embed/')) {
        videoId = u.pathname.split('/')[2] || '';
      } else if (u.pathname.startsWith('/shorts/')) {
        videoId = u.pathname.split('/')[2] || '';
      }
    }
    if (/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      return `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0`;
    }
    return null;
  } catch {
    return null;
  }
}

const KIND_ORDER: Record<'episode' | 'clip' | 'trailer', number> = {
  episode: 0,
  clip: 1,
  trailer: 2,
};

export function sortEpisodes<
  T extends { kind: 'episode' | 'clip' | 'trailer'; number: number; createdAt: number },
>(episodes: T[]): T[] {
  return [...episodes].sort((a, b) => {
    const ka = KIND_ORDER[a.kind] ?? 0;
    const kb = KIND_ORDER[b.kind] ?? 0;
    if (ka !== kb) return ka - kb;
    const na = Number.isFinite(a.number) ? a.number : 0;
    const nb = Number.isFinite(b.number) ? b.number : 0;
    if (na !== nb) return na - nb;
    return (a.createdAt || 0) - (b.createdAt || 0);
  });
}

export function getEpisodeKindLabel(kind: 'episode' | 'clip' | 'trailer'): string {
  if (kind === 'clip') return 'مقطع';
  if (kind === 'trailer') return 'إعلان';
  return 'حلقة';
}

export function padEpisodeNumber(n: number): string {
  const num = Number.isFinite(n) && n > 0 ? Math.floor(n) : 1;
  return String(num).padStart(2, '0');
}

