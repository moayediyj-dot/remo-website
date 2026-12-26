interface WorkerAssets {
  fetch(input: Request | string): Promise<Response>;
}

interface WorkerKV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

interface Env {
  ASSETS: WorkerAssets;
  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
  REMO_KV?: WorkerKV;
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

interface EdgeCacheLike {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
  delete(request: Request | string): Promise<boolean>;
}

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
};

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const CATALOG_KV_KEY = 'remo_catalog_v1';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const CATALOG_CACHE_TTL_SEC = 120;

const failedLoginAttempts = new Map<string, number[]>();
const revokedTokens = new Set<string>();

function jsonResponse(
  payload: unknown,
  status = 200,
  cacheControl = 'no-store',
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...JSON_HEADERS,
      'Cache-Control': cacheControl,
      ...(extraHeaders || {}),
    },
  });
}

function getEdgeCache(): EdgeCacheLike | null {
  try {
    const g = globalThis as unknown as { caches?: { default?: EdgeCacheLike } };
    return g.caches?.default ?? null;
  } catch {
    return null;
  }
}

function getCatalogCacheKey(origin: string): string {
  return `${origin}/__edge_cache/api/catalog`;
}

async function purgeCatalogEdgeCache(origin: string): Promise<void> {
  const cache = getEdgeCache();
  if (!cache) return;
  try {
    await cache.delete(getCatalogCacheKey(origin));
  } catch {
    // Non-fatal
  }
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

function normalizeCatalog(data: CatalogPayload): CatalogPayload {
  return {
    series: (Array.isArray(data.series) ? data.series : []).map((s) => ({
      ...s,
      episodes: sortEpisodes(Array.isArray(s.episodes) ? s.episodes : []),
    })),
    lists: (Array.isArray(data.lists) ? data.lists : []).slice().sort((a, b) => a.order - b.order),
    updatedAt: typeof data.updatedAt === 'number' && data.updatedAt > 0 ? data.updatedAt : Date.now(),
  };
}

function cleanText(raw: unknown, maxLen = 400): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

function isSafeUrlInput(raw: unknown): string {
  if (typeof raw !== 'string') return '';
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

function randomHex(byteLen: number): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array | null {
  try {
    const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
    const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function sha256Bytes(text: string): Promise<Uint8Array> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return new Uint8Array(digest);
}

async function verifyPassword(candidate: string, env: Env): Promise<boolean> {
  const expected = (env.ADMIN_PASSWORD || '').trim();
  if (!expected || !candidate) return false;
  const [a, b] = await Promise.all([sha256Bytes(candidate), sha256Bytes(expected)]);
  return constantTimeEqualBytes(a, b);
}

async function getSigningKey(env: Env): Promise<CryptoKey | null> {
  const rawSecret = (env.SESSION_SECRET || '').trim() ||
    ((env.ADMIN_PASSWORD || '').trim() ? `${env.ADMIN_PASSWORD!.trim()}:remo-session-v1` : '');
  if (!rawSecret) return null;
  const keyBytes = await sha256Bytes(rawSecret);
  return crypto.subtle.importKey(
    'raw',
    keyBytes.buffer as ArrayBuffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

async function createSessionToken(env: Env): Promise<{ token: string; expiresAt: number } | null> {
  const key = await getSigningKey(env);
  if (!key) return null;
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const jti = randomHex(12);
  const payload = JSON.stringify({ role: 'owner', jti, exp: expiresAt });
  const payloadB64 = toBase64Url(new TextEncoder().encode(payload));
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sigBuf));
  return { token: `${payloadB64}.${sigB64}`, expiresAt };
}

async function verifySessionToken(
  token: string,
  env: Env,
): Promise<{ valid: boolean; jti?: string }> {
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false };
  const [payloadB64, sigB64] = parts;
  const key = await getSigningKey(env);
  if (!key) return { valid: false };
  const expectedBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  const expectedBytes = new Uint8Array(expectedBuf);
  const providedBytes = fromBase64Url(sigB64);
  if (!providedBytes || !constantTimeEqualBytes(expectedBytes, providedBytes)) {
    return { valid: false };
  }
  const payloadBytes = fromBase64Url(payloadB64);
  if (!payloadBytes) return { valid: false };
  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as {
      role?: string;
      jti?: string;
      exp?: number;
    };
    if (parsed.role !== 'owner' || !parsed.jti || !parsed.exp) return { valid: false };
    if (Date.now() > parsed.exp) return { valid: false };
    if (revokedTokens.has(parsed.jti)) return { valid: false };
    return { valid: true, jti: parsed.jti };
  } catch {
    return { valid: false };
  }
}

function extractBearer(request: Request): string | null {
  const auth = request.headers.get('authorization') || '';
  if (auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    return token || null;
  }
  return null;
}

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const arr = (failedLoginAttempts.get(ip) || []).filter((t) => now - t < windowMs);
  failedLoginAttempts.set(ip, arr);
  return arr.length >= 10;
}

function recordFailedLogin(ip: string): void {
  const arr = failedLoginAttempts.get(ip) || [];
  arr.push(Date.now());
  failedLoginAttempts.set(ip, arr);
}

async function readJsonBody<T>(request: Request): Promise<{ ok: true; body: T } | { ok: false }> {
  try {
    const text = await request.text();
    if (!text.trim()) return { ok: true, body: {} as T };
    return { ok: true, body: JSON.parse(text) as T };
  } catch {
    return { ok: false };
  }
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
  return { series, lists, updatedAt: Date.now() };
}

async function loadCurrentCatalog(env: Env, origin: string): Promise<CatalogPayload | null> {
  if (env.REMO_KV) {
    try {
      const raw = await env.REMO_KV.get(CATALOG_KV_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CatalogPayload;
        if (Array.isArray(parsed.series) && Array.isArray(parsed.lists)) {
          return normalizeCatalog(parsed);
        }
      }
    } catch {
      // Fall through to Firestore / fallback JSON
    }
  }

  const cfg = await readAssetJson<PublicFirebaseConfig>(env, origin, '/firebase-config.json');
  const cloudCatalog = await loadCatalogFromFirestoreRest(cfg);
  if (cloudCatalog && cloudCatalog.series.length > 0) {
    return normalizeCatalog(cloudCatalog);
  }

  const fallback = await readAssetJson<CatalogPayload>(env, origin, '/catalog-fallback.json');
  if (fallback && Array.isArray(fallback.series) && Array.isArray(fallback.lists)) {
    return normalizeCatalog(fallback);
  }

  return null;
}

async function saveCatalogToKv(
  env: Env,
  origin: string,
  catalog: CatalogPayload,
): Promise<{ ok: true } | { ok: false; response: Response }> {
  if (!env.REMO_KV) {
    return {
      ok: false,
      response: jsonResponse(
        {
          error:
            'لحفظ التعديلات على Cloudflare بشكل دائم، أضف ربط KV مجاني باسم REMO_KV في إعدادات الـ Worker (Settings → Bindings → KV Namespace).',
        },
        503,
      ),
    };
  }
  const normalized = normalizeCatalog({ ...catalog, updatedAt: Date.now() });
  await env.REMO_KV.put(CATALOG_KV_KEY, JSON.stringify(normalized));
  await purgeCatalogEdgeCache(origin);
  return { ok: true };
}

async function requireAdmin(request: Request, env: Env): Promise<Response | null> {
  const token = extractBearer(request);
  if (!token) {
    return jsonResponse({ error: 'يلزم تسجيل الدخول كمالك أولاً.' }, 401);
  }
  const check = await verifySessionToken(token, env);
  if (!check.valid) {
    return jsonResponse({ error: 'انتهت الجلسة أو الرمز غير صالح.' }, 401);
  }
  return null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    try {
      // --- PUBLIC CONFIG ---
      if (pathname === '/api/public/firebase-config' && method === 'GET') {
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
          'public, max-age=300, s-maxage=3600',
        );
      }

      // --- HIGH-SCALE EDGE-CACHED PUBLIC CATALOG (built for 100k+ concurrent visitors) ---
      if (pathname === '/api/catalog' && (method === 'GET' || method === 'HEAD')) {
        const edgeCache = getEdgeCache();
        const cacheKey = getCatalogCacheKey(url.origin);

        if (edgeCache) {
          const cached = await edgeCache.match(cacheKey);
          if (cached) {
            const cachedEtag = cached.headers.get('etag');
            if (cachedEtag && request.headers.get('if-none-match') === cachedEtag) {
              return new Response(null, { status: 304, headers: cached.headers });
            }
            if (method === 'HEAD') {
              return new Response(null, { status: 200, headers: cached.headers });
            }
            return cached;
          }
        }

        const data = await loadCurrentCatalog(env, url.origin);
        if (!data) {
          return jsonResponse({ error: 'تعذر تحميل المسلسلات حالياً.' }, 503);
        }

        const etag = `W/"remo-${data.updatedAt}-${data.series.length}"`;
        const cacheHeader = `public, max-age=60, s-maxage=${CATALOG_CACHE_TTL_SEC}, stale-while-revalidate=600`;
        const res = jsonResponse(data, 200, cacheHeader, { ETag: etag });

        if (edgeCache) {
          try {
            await edgeCache.put(cacheKey, res.clone());
          } catch {
            // Non-fatal
          }
        }

        if (request.headers.get('if-none-match') === etag) {
          return new Response(null, { status: 304, headers: res.headers });
        }
        if (method === 'HEAD') {
          return new Response(null, { status: 200, headers: res.headers });
        }
        return res;
      }

      if (/^\/api\/series\/[a-zA-Z0-9_-]{1,128}\/view$/.test(pathname) && method === 'POST') {
        return jsonResponse({ ok: true }, 200);
      }

      // --- PASSWORD-ONLY ADMIN AUTH ---
      if (pathname === '/api/admin/status' && method === 'GET') {
        const hasEnvPass = Boolean((env.ADMIN_PASSWORD || '').trim());
        const token = extractBearer(request);
        const authenticated = token ? (await verifySessionToken(token, env)).valid : false;
        return jsonResponse({
          usingEnvPassword: hasEnvPass,
          configured: hasEnvPass,
          needsSetup: false,
          authenticated,
          cloudOnly: true,
          missingSecret: !hasEnvPass,
          kvBound: Boolean(env.REMO_KV),
        });
      }

      if (pathname === '/api/admin/login' && method === 'POST') {
        if (!(env.ADMIN_PASSWORD || '').trim()) {
          return jsonResponse(
            {
              error:
                'أضف كلمة مرور المالك في Cloudflare أولاً: Settings → Variables and Secrets → أضف متغيراً سرياً باسم ADMIN_PASSWORD.',
            },
            503,
          );
        }
        const ip = request.headers.get('cf-connecting-ip') || 'unknown';
        if (isRateLimited(ip)) {
          return jsonResponse({ error: 'محاولات كثيرة. انتظر 15 دقيقة ثم حاول مجدداً.' }, 429);
        }
        const bodyRes = await readJsonBody<{ password?: unknown }>(request);
        if (!bodyRes.ok) {
          return jsonResponse({ error: 'صيغة البيانات المرسلة (JSON) غير صالحة.' }, 400);
        }
        const password = typeof bodyRes.body.password === 'string' ? bodyRes.body.password : '';
        const ok = await verifyPassword(password, env);
        if (!ok) {
          recordFailedLogin(ip);
          return jsonResponse({ error: 'كلمة المرور غير صحيحة.' }, 401);
        }
        failedLoginAttempts.delete(ip);
        const session = await createSessionToken(env);
        if (!session) {
          return jsonResponse({ error: 'تعذر إنشاء جلسة الدخول.' }, 500);
        }
        return jsonResponse(session, 200);
      }

      if (pathname === '/api/admin/logout' && method === 'POST') {
        const token = extractBearer(request);
        if (token) {
          const check = await verifySessionToken(token, env);
          if (check.jti) revokedTokens.add(check.jti);
        }
        return jsonResponse({ ok: true });
      }

      if (pathname === '/api/admin/setup' || pathname === '/api/admin/change-password') {
        return jsonResponse(
          {
            error:
              'على Cloudflare Workers يتم تغيير كلمة المرور مباشرةً من: Settings → Variables and Secrets → ADMIN_PASSWORD.',
          },
          400,
        );
      }

      // Direct file uploads are not stored on Worker disk (use YouTube / Cloudflare R2 / direct MP4 URL)
      if (pathname.startsWith('/api/admin/upload')) {
        const authErr = await requireAdmin(request, env);
        if (authErr) return authErr;
        return jsonResponse(
          {
            error:
              'على Cloudflare Workers لا يوجد تخزين ملفات محلي. ارفع الفيديو على YouTube (غير مدرج) أو Cloudflare R2 والصق الرابط المباشر في خانة رابط الفيديو.',
          },
          400,
        );
      }

      // --- PROTECTED ADMIN CATALOG CRUD ---
      if (pathname === '/api/admin/catalog' && method === 'GET') {
        const authErr = await requireAdmin(request, env);
        if (authErr) return authErr;
        const data = await loadCurrentCatalog(env, url.origin);
        return jsonResponse(data || { series: [], lists: [], updatedAt: Date.now() });
      }

      if (pathname === '/api/admin/series' && method === 'POST') {
        const authErr = await requireAdmin(request, env);
        if (authErr) return authErr;
        const bodyRes = await readJsonBody<Record<string, unknown>>(request);
        if (!bodyRes.ok) return jsonResponse({ error: 'صيغة JSON غير صالحة.' }, 400);
        const body = bodyRes.body;
        const title = cleanText(body.title, 120);
        if (!title) return jsonResponse({ error: 'عنوان المسلسل مطلوب.' }, 400);

        const data = (await loadCurrentCatalog(env, url.origin)) || {
          series: [],
          lists: [],
          updatedAt: Date.now(),
        };
        const statusRaw = body.status;
        const status: SeriesItem['status'] =
          statusRaw === 'مكتمل' || statusRaw === 'قريباً' ? statusRaw : 'مستمر';
        const featured = Boolean(body.featured);
        if (featured) data.series.forEach((s) => (s.featured = false));
        const posterUrl = isSafeUrlInput(body.posterUrl);
        const bannerUrl = isSafeUrlInput(body.bannerUrl) || posterUrl;
        const newSeries: SeriesItem = {
          id: `s-${Date.now()}-${randomHex(3)}`,
          title,
          tagline: cleanText(body.tagline, 200),
          synopsis: cleanText(body.synopsis, 1200),
          genre: cleanText(body.genre, 60) || 'دراما عربية',
          year:
            Number(body.year) >= 1950 && Number(body.year) <= 2100
              ? Math.floor(Number(body.year))
              : new Date().getFullYear(),
          rating: cleanText(body.rating, 10) || '8.5',
          status,
          cast: Array.isArray(body.cast)
            ? body.cast.map((c) => cleanText(c, 60)).filter(Boolean).slice(0, 12)
            : [],
          posterUrl,
          bannerUrl,
          featured,
          views: 0,
          episodes: [],
          createdAt: Date.now(),
        };
        data.series.unshift(newSeries);
        if (Array.isArray(body.listIds)) {
          data.lists.forEach((list) => {
            if (body.listIds && Array.isArray(body.listIds) && body.listIds.includes(list.id)) {
              if (!list.seriesIds.includes(newSeries.id)) list.seriesIds.unshift(newSeries.id);
            }
          });
        }
        const saved = await saveCatalogToKv(env, url.origin, data);
        if (!saved.ok) return saved.response;
        return jsonResponse(newSeries, 201);
      }

      const seriesMatch = /^\/api\/admin\/series\/([a-zA-Z0-9_-]{1,128})$/.exec(pathname);
      if (seriesMatch && method === 'PUT') {
        const authErr = await requireAdmin(request, env);
        if (authErr) return authErr;
        const bodyRes = await readJsonBody<Record<string, unknown>>(request);
        if (!bodyRes.ok) return jsonResponse({ error: 'صيغة JSON غير صالحة.' }, 400);
        const data = (await loadCurrentCatalog(env, url.origin)) || {
          series: [],
          lists: [],
          updatedAt: Date.now(),
        };
        const target = data.series.find((s) => s.id === seriesMatch[1]);
        if (!target) return jsonResponse({ error: 'المسلسل غير موجود.' }, 404);
        const body = bodyRes.body;
        if (typeof body.title === 'string' && cleanText(body.title, 120)) {
          target.title = cleanText(body.title, 120);
        }
        if (body.tagline !== undefined) target.tagline = cleanText(body.tagline, 200);
        if (body.synopsis !== undefined) target.synopsis = cleanText(body.synopsis, 1200);
        if (body.genre !== undefined) target.genre = cleanText(body.genre, 60) || target.genre;
        if (Number(body.year) >= 1950 && Number(body.year) <= 2100) {
          target.year = Math.floor(Number(body.year));
        }
        if (body.rating !== undefined) target.rating = cleanText(body.rating, 10) || target.rating;
        if (body.status === 'مستمر' || body.status === 'مكتمل' || body.status === 'قريباً') {
          target.status = body.status;
        }
        if (Array.isArray(body.cast)) {
          target.cast = body.cast.map((c) => cleanText(c, 60)).filter(Boolean).slice(0, 12);
        }
        if (body.posterUrl !== undefined) target.posterUrl = isSafeUrlInput(body.posterUrl);
        if (body.bannerUrl !== undefined) {
          target.bannerUrl = isSafeUrlInput(body.bannerUrl) || target.posterUrl;
        }
        if (typeof body.featured === 'boolean') {
          if (body.featured) data.series.forEach((s) => (s.featured = false));
          target.featured = body.featured;
        }
        if (Array.isArray(body.listIds)) {
          data.lists.forEach((list) => {
            const shouldContain = (body.listIds as unknown[]).includes(list.id);
            const contains = list.seriesIds.includes(target.id);
            if (shouldContain && !contains) list.seriesIds.push(target.id);
            if (!shouldContain && contains) {
              list.seriesIds = list.seriesIds.filter((id) => id !== target.id);
            }
          });
        }
        const saved = await saveCatalogToKv(env, url.origin, data);
        if (!saved.ok) return saved.response;
        return jsonResponse(target);
      }

      if (seriesMatch && method === 'DELETE') {
        const authErr = await requireAdmin(request, env);
        if (authErr) return authErr;
        const data = (await loadCurrentCatalog(env, url.origin)) || {
          series: [],
          lists: [],
          updatedAt: Date.now(),
        };
        const before = data.series.length;
        data.series = data.series.filter((s) => s.id !== seriesMatch[1]);
        if (data.series.length === before) return jsonResponse({ error: 'المسلسل غير موجود.' }, 404);
        data.lists.forEach((l) => {
          l.seriesIds = l.seriesIds.filter((id) => id !== seriesMatch[1]);
        });
        const saved = await saveCatalogToKv(env, url.origin, data);
        if (!saved.ok) return saved.response;
        return jsonResponse({ ok: true });
      }

      const epReorderMatch =
        /^\/api\/admin\/series\/([a-zA-Z0-9_-]{1,128})\/episodes\/reorder$/.exec(pathname);
      if (epReorderMatch && method === 'POST') {
        const authErr = await requireAdmin(request, env);
        if (authErr) return authErr;
        const bodyRes = await readJsonBody<{ orderedIds?: unknown }>(request);
        if (!bodyRes.ok) return jsonResponse({ error: 'صيغة JSON غير صالحة.' }, 400);
        const orderedIds = Array.isArray(bodyRes.body.orderedIds)
          ? bodyRes.body.orderedIds.filter((id): id is string => typeof id === 'string')
          : [];
        if (orderedIds.length === 0) return jsonResponse({ error: 'قائمة الترتيب مطلوبة.' }, 400);
        const data = (await loadCurrentCatalog(env, url.origin)) || {
          series: [],
          lists: [],
          updatedAt: Date.now(),
        };
        const series = data.series.find((s) => s.id === epReorderMatch[1]);
        if (!series) return jsonResponse({ error: 'المسلسل غير موجود.' }, 404);
        const byId = new Map(series.episodes.map((e) => [e.id, e]));
        const counts: Record<Episode['kind'], number> = { episode: 0, clip: 0, trailer: 0 };
        const nextList: Episode[] = [];
        for (const id of orderedIds) {
          const ep = byId.get(id);
          if (!ep) continue;
          counts[ep.kind] += 1;
          ep.number = counts[ep.kind];
          nextList.push(ep);
          byId.delete(id);
        }
        for (const ep of byId.values()) {
          counts[ep.kind] += 1;
          ep.number = counts[ep.kind];
          nextList.push(ep);
        }
        series.episodes = sortEpisodes(nextList);
        const saved = await saveCatalogToKv(env, url.origin, data);
        if (!saved.ok) return saved.response;
        return jsonResponse({ ok: true, episodes: series.episodes });
      }

      const epCreateMatch =
        /^\/api\/admin\/series\/([a-zA-Z0-9_-]{1,128})\/episodes$/.exec(pathname);
      if (epCreateMatch && method === 'POST') {
        const authErr = await requireAdmin(request, env);
        if (authErr) return authErr;
        const bodyRes = await readJsonBody<Record<string, unknown>>(request);
        if (!bodyRes.ok) return jsonResponse({ error: 'صيغة JSON غير صالحة.' }, 400);
        const data = (await loadCurrentCatalog(env, url.origin)) || {
          series: [],
          lists: [],
          updatedAt: Date.now(),
        };
        const series = data.series.find((s) => s.id === epCreateMatch[1]);
        if (!series) return jsonResponse({ error: 'المسلسل غير موجود.' }, 404);
        const body = bodyRes.body;
        const title = cleanText(body.title, 150);
        if (!title) return jsonResponse({ error: 'عنوان الحلقة أو المقطع مطلوب.' }, 400);
        const kind: Episode['kind'] =
          body.kind === 'clip' || body.kind === 'trailer' ? body.kind : 'episode';
        const ep: Episode = {
          id: `ep-${Date.now()}-${randomHex(3)}`,
          number: Number(body.number) > 0 ? Math.floor(Number(body.number)) : series.episodes.length + 1,
          title,
          description: cleanText(body.description, 600),
          duration: cleanText(body.duration, 24) || '—',
          videoUrl: isSafeUrlInput(body.videoUrl),
          thumbnailUrl: isSafeUrlInput(body.thumbnailUrl) || series.bannerUrl || series.posterUrl,
          kind,
          views: 0,
          createdAt: Date.now(),
        };
        series.episodes.push(ep);
        series.episodes = sortEpisodes(series.episodes);
        const saved = await saveCatalogToKv(env, url.origin, data);
        if (!saved.ok) return saved.response;
        return jsonResponse(ep, 201);
      }

      const epItemMatch =
        /^\/api\/admin\/series\/([a-zA-Z0-9_-]{1,128})\/episodes\/([a-zA-Z0-9_-]{1,128})$/.exec(
          pathname,
        );
      if (epItemMatch && method === 'PUT') {
        const authErr = await requireAdmin(request, env);
        if (authErr) return authErr;
        const bodyRes = await readJsonBody<Record<string, unknown>>(request);
        if (!bodyRes.ok) return jsonResponse({ error: 'صيغة JSON غير صالحة.' }, 400);
        const data = (await loadCurrentCatalog(env, url.origin)) || {
          series: [],
          lists: [],
          updatedAt: Date.now(),
        };
        const series = data.series.find((s) => s.id === epItemMatch[1]);
        const ep = series?.episodes.find((e) => e.id === epItemMatch[2]);
        if (!series || !ep) return jsonResponse({ error: 'المقطع غير موجود.' }, 404);
        const body = bodyRes.body;
        if (typeof body.title === 'string' && cleanText(body.title, 150)) {
          ep.title = cleanText(body.title, 150);
        }
        if (body.description !== undefined) ep.description = cleanText(body.description, 600);
        if (body.duration !== undefined) ep.duration = cleanText(body.duration, 24) || ep.duration;
        if (Number(body.number) > 0) ep.number = Math.floor(Number(body.number));
        if (body.videoUrl !== undefined) ep.videoUrl = isSafeUrlInput(body.videoUrl);
        if (body.thumbnailUrl !== undefined) ep.thumbnailUrl = isSafeUrlInput(body.thumbnailUrl);
        if (body.kind === 'episode' || body.kind === 'clip' || body.kind === 'trailer') {
          ep.kind = body.kind;
        }
        series.episodes = sortEpisodes(series.episodes);
        const saved = await saveCatalogToKv(env, url.origin, data);
        if (!saved.ok) return saved.response;
        return jsonResponse(ep);
      }

      if (epItemMatch && method === 'DELETE') {
        const authErr = await requireAdmin(request, env);
        if (authErr) return authErr;
        const data = (await loadCurrentCatalog(env, url.origin)) || {
          series: [],
          lists: [],
          updatedAt: Date.now(),
        };
        const series = data.series.find((s) => s.id === epItemMatch[1]);
        if (!series) return jsonResponse({ error: 'المسلسل غير موجود.' }, 404);
        series.episodes = series.episodes.filter((e) => e.id !== epItemMatch[2]);
        const saved = await saveCatalogToKv(env, url.origin, data);
        if (!saved.ok) return saved.response;
        return jsonResponse({ ok: true });
      }

      if (pathname === '/api/admin/lists' && method === 'POST') {
        const authErr = await requireAdmin(request, env);
        if (authErr) return authErr;
        const bodyRes = await readJsonBody<Record<string, unknown>>(request);
        if (!bodyRes.ok) return jsonResponse({ error: 'صيغة JSON غير صالحة.' }, 400);
        const title = cleanText(bodyRes.body.title, 120);
        if (!title) return jsonResponse({ error: 'اسم القائمة مطلوب.' }, 400);
        const data = (await loadCurrentCatalog(env, url.origin)) || {
          series: [],
          lists: [],
          updatedAt: Date.now(),
        };
        const list: CuratedList = {
          id: `list-${Date.now()}-${randomHex(3)}`,
          title,
          subtitle: cleanText(bodyRes.body.subtitle, 220),
          seriesIds: Array.isArray(bodyRes.body.seriesIds)
            ? bodyRes.body.seriesIds.filter((id): id is string => typeof id === 'string')
            : [],
          order: data.lists.length + 1,
        };
        data.lists.push(list);
        const saved = await saveCatalogToKv(env, url.origin, data);
        if (!saved.ok) return saved.response;
        return jsonResponse(list, 201);
      }

      const listMatch = /^\/api\/admin\/lists\/([a-zA-Z0-9_-]{1,128})$/.exec(pathname);
      if (listMatch && method === 'PUT') {
        const authErr = await requireAdmin(request, env);
        if (authErr) return authErr;
        const bodyRes = await readJsonBody<Record<string, unknown>>(request);
        if (!bodyRes.ok) return jsonResponse({ error: 'صيغة JSON غير صالحة.' }, 400);
        const data = (await loadCurrentCatalog(env, url.origin)) || {
          series: [],
          lists: [],
          updatedAt: Date.now(),
        };
        const list = data.lists.find((l) => l.id === listMatch[1]);
        if (!list) return jsonResponse({ error: 'القائمة غير موجودة.' }, 404);
        if (typeof bodyRes.body.title === 'string' && cleanText(bodyRes.body.title, 120)) {
          list.title = cleanText(bodyRes.body.title, 120);
        }
        if (bodyRes.body.subtitle !== undefined) {
          list.subtitle = cleanText(bodyRes.body.subtitle, 220);
        }
        if (Array.isArray(bodyRes.body.seriesIds)) {
          list.seriesIds = bodyRes.body.seriesIds.filter((id): id is string => typeof id === 'string');
        }
        if (typeof bodyRes.body.order === 'number') list.order = bodyRes.body.order;
        const saved = await saveCatalogToKv(env, url.origin, data);
        if (!saved.ok) return saved.response;
        return jsonResponse(list);
      }

      if (listMatch && method === 'DELETE') {
        const authErr = await requireAdmin(request, env);
        if (authErr) return authErr;
        const data = (await loadCurrentCatalog(env, url.origin)) || {
          series: [],
          lists: [],
          updatedAt: Date.now(),
        };
        data.lists = data.lists.filter((l) => l.id !== listMatch[1]);
        data.lists
          .sort((a, b) => a.order - b.order)
          .forEach((l, idx) => {
            l.order = idx + 1;
          });
        const saved = await saveCatalogToKv(env, url.origin, data);
        if (!saved.ok) return saved.response;
        return jsonResponse({ ok: true });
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
