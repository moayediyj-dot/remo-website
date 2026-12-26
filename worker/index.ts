interface WorkerAssets {
  fetch(input: Request | string): Promise<Response>;
}

interface Env {
  ASSETS: WorkerAssets;
}

interface PublicFirebaseConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
}

interface Episode {
  id: string;
  number: number;
  title: string;
  description: string;
  duration: string;
  videoUrl: string;
  thumbnailUrl: string;
  kind: 'episode' | 'clip' | 'trailer';
  views: number;
  createdAt: number;
}

interface SeriesItem {
  id: string;
  title: string;
  tagline: string;
  synopsis: string;
  genre: string;
  year: number;
  rating: string;
  status: 'مستمر' | 'مكتمل' | 'قريباً';
  cast: string[];
  posterUrl: string;
  bannerUrl: string;
  featured: boolean;
  views: number;
  episodes: Episode[];
  createdAt: number;
}

interface CuratedList {
  id: string;
  title: string;
  subtitle: string;
  seriesIds: string[];
  order: number;
}

interface CatalogPayload {
  series: SeriesItem[];
  lists: CuratedList[];
  updatedAt: number;
}

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
}

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreValue>;
}

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
};

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function jsonResponse(payload: unknown, status = 200, cacheControl = 'no-store'): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...JSON_HEADERS,
      'Cache-Control': cacheControl,
    },
  });
}

function sortEpisodes(list: Episode[]): Episode[] {
  const kindOrder: Record<Episode['kind'], number> = { episode: 0, clip: 1, trailer: 2 };
  return [...list].sort((a, b) => {
    const kDiff = (kindOrder[a.kind] ?? 0) - (kindOrder[b.kind] ?? 0);
    if (kDiff !== 0) return kDiff;
    if (a.number !== b.number) return a.number - b.number;
    return a.createdAt - b.createdAt;
  });
}

async function readAssetJson<T>(env: Env, origin: string, assetPath: string): Promise<T | null> {
  try {
    const res = await env.ASSETS.fetch(new URL(assetPath, origin).toString());
    if (!res.ok) return null;
    const text = await res.text();
    const trimmed = text.trim();
    if (!trimmed || trimmed.startsWith('<')) return null;
    return JSON.parse(trimmed) as T;
  } catch {
    return null;
  }
}

function docIdFromName(name?: string): string {
  if (!name) return '';
  const parts = name.split('/');
  return parts[parts.length - 1] || '';
}

function getStr(fields: Record<string, FirestoreValue>, key: string, fallback = ''): string {
  const v = fields[key]?.stringValue;
  return typeof v === 'string' ? v : fallback;
}

function getNum(fields: Record<string, FirestoreValue>, key: string, fallback = 0): number {
  const val = fields[key];
  if (typeof val?.doubleValue === 'number' && Number.isFinite(val.doubleValue)) return val.doubleValue;
  if (typeof val?.integerValue === 'string') {
    const n = Number(val.integerValue);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function getBool(fields: Record<string, FirestoreValue>, key: string): boolean {
  return Boolean(fields[key]?.booleanValue);
}

function getStrArray(fields: Record<string, FirestoreValue>, key: string, max = 50): string[] {
  const vals = fields[key]?.arrayValue?.values;
  if (!Array.isArray(vals)) return [];
  return vals
    .map((item) => item.stringValue)
    .filter((s): s is string => typeof s === 'string' && s.length > 0)
    .slice(0, max);
}

function getMillis(fields: Record<string, FirestoreValue>, key: string): number {
  const ts = fields[key]?.timestampValue;
  if (ts) {
    const parsed = Date.parse(ts);
    if (Number.isFinite(parsed)) return parsed;
  }
  const num = getNum(fields, key, 0);
  return num > 0 ? num : Date.now();
}

async function fetchFirestoreCollection(
  baseUrl: string,
  parentSubPath: string,
  collectionId: string,
  limitCount: number,
  apiKey?: string,
): Promise<FirestoreDocument[] | null> {
  try {
    const keyParam = apiKey ? `?key=${encodeURIComponent(apiKey)}` : '';
    const queryBase = parentSubPath ? `${baseUrl}/${parentSubPath}` : baseUrl;
    const url = `${queryBase}:runQuery${keyParam}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          limit: limitCount,
        },
      }),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const text = await res.text();
    const trimmed = text.trim();
    if (!trimmed || trimmed.startsWith('<')) return null;
    const parsed = JSON.parse(trimmed) as Array<{ document?: FirestoreDocument }>;
    if (!Array.isArray(parsed)) return null;
    return parsed
      .map((entry) => entry.document)
      .filter((d): d is FirestoreDocument => Boolean(d && d.name));
  } catch {
    return null;
  }
}

async function loadCatalogFromFirestoreRest(
  cfg: PublicFirebaseConfig | null,
): Promise<CatalogPayload | null> {
  if (!cfg?.projectId || !cfg?.firestoreDatabaseId) return null;
  const baseUrl =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}` +
    `/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents`;

  const [seriesDocs, listDocs] = await Promise.all([
    fetchFirestoreCollection(baseUrl, '', 'series', 50, cfg.apiKey),
    fetchFirestoreCollection(baseUrl, '', 'lists', 30, cfg.apiKey),
  ]);

  if (!seriesDocs || seriesDocs.length === 0) return null;

  const series: SeriesItem[] = await Promise.all(
    seriesDocs.map(async (doc) => {
      const id = docIdFromName(doc.name);
      const f = doc.fields || {};
      const statusRaw = getStr(f, 'status', 'مستمر');
      const status: SeriesItem['status'] =
        statusRaw === 'مكتمل' || statusRaw === 'قريباً' ? statusRaw : 'مستمر';

      let episodes: Episode[] = [];
      if (VALID_ID_RE.test(id)) {
        const epDocs = await fetchFirestoreCollection(
          baseUrl,
          `series/${encodeURIComponent(id)}`,
          'episodes',
          200,
          cfg.apiKey,
        );
        if (epDocs) {
          episodes = epDocs.map((epDoc) => {
            const ef = epDoc.fields || {};
            const kindRaw = getStr(ef, 'kind', 'episode');
            const kind: Episode['kind'] =
              kindRaw === 'clip' || kindRaw === 'trailer' ? kindRaw : 'episode';
            return {
              id: docIdFromName(epDoc.name),
              number: Math.max(1, getNum(ef, 'number', 1)),
              title: getStr(ef, 'title', ''),
              description: getStr(ef, 'description', ''),
              duration: getStr(ef, 'duration', '—'),
              videoUrl: getStr(ef, 'videoUrl', ''),
              thumbnailUrl: getStr(ef, 'thumbnailUrl', ''),
              kind,
              views: Math.max(0, getNum(ef, 'views', 0)),
              createdAt: getMillis(ef, 'createdAt'),
            };
          });
        }
      }

      return {
        id,
        title: getStr(f, 'title', ''),
        tagline: getStr(f, 'tagline', ''),
        synopsis: getStr(f, 'synopsis', ''),
        genre: getStr(f, 'genre', 'دراما عربية'),
        year: getNum(f, 'year', new Date().getFullYear()),
        rating: getStr(f, 'rating', '8.5'),
        status,
        cast: getStrArray(f, 'cast', 20),
        posterUrl: getStr(f, 'posterUrl', ''),
        bannerUrl: getStr(f, 'bannerUrl', ''),
        featured: getBool(f, 'featured'),
        views: Math.max(0, getNum(f, 'views', 0)),
        episodes: sortEpisodes(episodes),
        createdAt: getMillis(f, 'createdAt'),
      };
    }),
  );

  const lists: CuratedList[] = (listDocs || [])
    .map((lDoc) => {
      const lf = lDoc.fields || {};
      return {
        id: docIdFromName(lDoc.name),
        title: getStr(lf, 'title', ''),
        subtitle: getStr(lf, 'subtitle', ''),
        seriesIds: getStrArray(lf, 'seriesIds', 50),
        order: getNum(lf, 'order', 0),
      };
    })
    .sort((a, b) => a.order - b.order);

  series.sort((a, b) => b.createdAt - a.createdAt);

  return {
    series,
    lists,
    updatedAt: Date.now(),
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    try {
      if (pathname === '/api/public/firebase-config' && request.method === 'GET') {
        const cfg = await readAssetJson<PublicFirebaseConfig>(
          env,
          url.origin,
          '/firebase-config.json',
        );
        if (!cfg || !cfg.projectId || !cfg.firestoreDatabaseId) {
          return jsonResponse({ error: 'إعدادات قاعدة البيانات غير متوفرة.' }, 404);
        }
        return jsonResponse(
          {
            projectId: cfg.projectId || '',
            appId: cfg.appId || '',
            apiKey: cfg.apiKey || '',
            authDomain: cfg.authDomain || '',
            firestoreDatabaseId: cfg.firestoreDatabaseId || '',
            storageBucket: cfg.storageBucket || '',
            messagingSenderId: cfg.messagingSenderId || '',
          },
          200,
          'public, max-age=300',
        );
      }

      if (pathname === '/api/catalog' && request.method === 'GET') {
        const cfg = await readAssetJson<PublicFirebaseConfig>(
          env,
          url.origin,
          '/firebase-config.json',
        );
        const cloudCatalog = await loadCatalogFromFirestoreRest(cfg);
        if (cloudCatalog && cloudCatalog.series.length > 0) {
          return jsonResponse(cloudCatalog, 200, 'public, max-age=30');
        }

        const fallback = await readAssetJson<CatalogPayload>(
          env,
          url.origin,
          '/catalog-fallback.json',
        );
        if (fallback && Array.isArray(fallback.series) && Array.isArray(fallback.lists)) {
          return jsonResponse(
            {
              series: fallback.series.map((s) => ({
                ...s,
                episodes: sortEpisodes(Array.isArray(s.episodes) ? s.episodes : []),
              })),
              lists: [...fallback.lists].sort((a, b) => a.order - b.order),
              updatedAt: fallback.updatedAt || Date.now(),
            },
            200,
            'public, max-age=60',
          );
        }

        return jsonResponse({ error: 'تعذر تحميل المسلسلات حالياً.' }, 503);
      }

      if (/^\/api\/series\/[a-zA-Z0-9_-]{1,128}\/view$/.test(pathname) && request.method === 'POST') {
        return jsonResponse({ ok: true }, 200);
      }

      if (pathname === '/api/admin/status' && request.method === 'GET') {
        return jsonResponse({
          usingEnvPassword: false,
          configured: false,
          needsSetup: false,
          authenticated: false,
          cloudOnly: true,
        });
      }

      if (pathname.startsWith('/api/')) {
        return jsonResponse(
          { error: 'هذا المسار غير متاح على الاستضافة السحابية.' },
          404,
        );
      }

      if (pathname === '/admin' || pathname === '/admin/' || pathname === '/admin.html') {
        return env.ASSETS.fetch(new URL('/admin.html', url.origin).toString());
      }

      return env.ASSETS.fetch(request);
    } catch {
      if (pathname.startsWith('/api/')) {
        return jsonResponse({ error: 'حدث خطأ غير متوقع في الخادم.' }, 500);
      }
      return new Response('Internal Server Error', { status: 500 });
    }
  },
};
