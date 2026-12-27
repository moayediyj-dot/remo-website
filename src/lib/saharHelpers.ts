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
  if (
    trimmed.startsWith('/uploads/') ||
    trimmed.startsWith('/src/assets/') ||
    trimmed.startsWith('/assets/')
  ) {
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
    } else if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      if (u.pathname.startsWith('/watch')) {
        videoId = u.searchParams.get('v') || '';
      } else if (u.pathname.startsWith('/embed/')) {
        videoId = u.pathname.split('/')[2] || '';
      } else if (u.pathname.startsWith('/shorts/')) {
        videoId = u.pathname.split('/')[2] || '';
      } else if (u.pathname.startsWith('/live/')) {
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

export type ResolvedVideoSource =
  | { kind: 'embed'; url: string; provider: 'youtube' | 'gdrive' | 'vimeo' | 'dailymotion' }
  | { kind: 'direct'; url: string }
  | { kind: 'none'; url: '' };

/** Resolves YouTube, Google Drive, Vimeo, Dailymotion, Dropbox, and direct MP4/WebM URLs cleanly. */
export function resolveVideoSource(raw?: string): ResolvedVideoSource {
  const clean = safeMediaUrl(raw);
  if (!clean) return { kind: 'none', url: '' };

  const yt = getYouTubeEmbedUrl(clean);
  if (yt) return { kind: 'embed', url: yt, provider: 'youtube' };

  if (clean.startsWith('/uploads/') || clean.startsWith('/src/assets/') || clean.startsWith('/assets/')) {
    return { kind: 'direct', url: clean };
  }

  try {
    const u = new URL(clean);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();

    // Google Drive share links -> embedded preview player
    if (host === 'drive.google.com') {
      const fileMatch = /\/file\/d\/([a-zA-Z0-9_-]{10,})/.exec(u.pathname);
      const id = fileMatch?.[1] || u.searchParams.get('id') || '';
      if (id && /^[a-zA-Z0-9_-]{10,}$/.test(id)) {
        return {
          kind: 'embed',
          url: `https://drive.google.com/file/d/${id}/preview`,
          provider: 'gdrive',
        };
      }
    }

    // Vimeo links -> player.vimeo.com
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      const vMatch = /\/(?:video\/)?(\d{5,15})/.exec(u.pathname);
      if (vMatch?.[1]) {
        return {
          kind: 'embed',
          url: `https://player.vimeo.com/video/${vMatch[1]}?autoplay=1`,
          provider: 'vimeo',
        };
      }
    }

    // Dailymotion links -> embed player
    if (host === 'dailymotion.com' || host === 'dai.ly') {
      let dmId = '';
      if (host === 'dai.ly') {
        dmId = u.pathname.replace('/', '').split('/')[0];
      } else {
        const dmMatch = /\/(?:embed\/)?video\/([a-zA-Z0-9]+)/.exec(u.pathname);
        dmId = dmMatch?.[1] || '';
      }
      if (dmId && /^[a-zA-Z0-9]{4,16}$/.test(dmId)) {
        return {
          kind: 'embed',
          url: `https://www.dailymotion.com/embed/video/${dmId}?autoplay=1`,
          provider: 'dailymotion',
        };
      }
    }

    // Dropbox share links -> direct raw stream URL
    if (host === 'dropbox.com' || host === 'dl.dropboxusercontent.com') {
      const direct = new URL(u.toString());
      direct.hostname = 'dl.dropboxusercontent.com';
      direct.searchParams.delete('dl');
      direct.searchParams.set('raw', '1');
      return { kind: 'direct', url: direct.toString() };
    }

    return { kind: 'direct', url: clean };
  } catch {
    return { kind: 'direct', url: clean };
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

export interface SafeJsonResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
}

export async function fetchJsonSafe<T>(
  url: string,
  init?: RequestInit,
): Promise<SafeJsonResult<T>> {
  try {
    const res = await fetch(url, init);
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const text = await res.text();
    const trimmed = text.trim();
    const looksLikeHtml = trimmed.startsWith('<');
    if (looksLikeHtml || (contentType && !contentType.includes('application/json') && !contentType.includes('+json'))) {
      return {
        ok: false,
        status: res.status,
        data: null,
        error: 'الخادم أعاد صفحة HTML بدلاً من بيانات JSON.',
      };
    }
    if (!trimmed) {
      return {
        ok: res.ok,
        status: res.status,
        data: null,
        error: res.ok ? undefined : 'استجابة فارغة من الخادم.',
      };
    }
    const parsed = JSON.parse(trimmed) as T;
    if (!res.ok) {
      const errMsg =
        parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
          ? (parsed as { error: string }).error
          : 'تعذر تحميل البيانات حالياً.';
      return { ok: false, status: res.status, data: parsed, error: errMsg };
    }
    return { ok: true, status: res.status, data: parsed };
  } catch {
    return {
      ok: false,
      status: 0,
      data: null,
      error: 'تعذر الاتصال بالخادم أو قراءة البيانات.',
    };
  }
}
