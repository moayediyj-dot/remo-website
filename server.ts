import { execFile } from 'child_process';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, 'data');
const UPLOADS_DIR = path.resolve(__dirname, 'uploads');
const UPLOADS_THUMBS_DIR = path.resolve(UPLOADS_DIR, '.thumbs');
const CATALOG_FILE = path.join(DATA_DIR, 'catalog.json');
const OWNER_FILE = path.join(DATA_DIR, 'owner.json');
const FIREBASE_CONFIG_FILE = path.resolve(__dirname, 'firebase-applet-config.json');
const MAX_UPLOAD_BYTES = 150 * 1024 * 1024; // 150 MB

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_THUMBS_DIR, { recursive: true });

// Signing secret stays strictly in server memory if env var is absent
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const revokedTokenIds = new Set<string>();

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

interface CatalogData {
  series: SeriesItem[];
  lists: CuratedList[];
  updatedAt: number;
}

interface OwnerAuthRecord {
  salt: string;
  hash: string;
  updatedAt: number;
}

const DEFAULT_CATALOG: CatalogData = {
  series: [
    {
      id: 's-layali-alward',
      title: 'ظلال العاصمة',
      tagline: 'حين تنكشف الأسرار خلف الزجاج الأسود، لا يبقى للولاء ثمن.',
      synopsis:
        'في قلب مدينة لا تنام، يجد رجل أعمال نافذ نفسه محاصراً بين إرث عائلته المليء بالغموض وصفقة كبرى قد تقلب موازين القوة في المنطقة. دراما تشويقية فاخرة تتصاعد أحداثها مع كل حلقة.',
      genre: 'تشويق ودراما',
      year: 2026,
      rating: '9.1',
      status: 'مستمر',
      cast: ['خالد السالم', 'ندى المنصور', 'طارق العتيبي', 'ريم الحسن'],
      posterUrl: '/src/assets/images/series_palace_drama_1798280560616.jpg',
      bannerUrl: '/src/assets/images/series_hero_amethyst_1798280559684.jpg',
      featured: true,
      views: 184200,
      createdAt: Date.now() - 86400000 * 6,
      episodes: [
        {
          id: 'ep-101',
          number: 1,
          title: 'الليلة التي تغيّر فيها كل شيء',
          description: 'تبدأ القصة باجتماع سري في الطابق الأخير ينتهي بانقطاع مفاجئ للاتصال ورسالة مجهولة.',
          duration: '46 د',
          videoUrl: '',
          thumbnailUrl: '/src/assets/images/series_hero_amethyst_1798280559684.jpg',
          kind: 'episode',
          views: 74200,
          createdAt: Date.now() - 86400000 * 6,
        },
        {
          id: 'ep-102',
          number: 2,
          title: 'الملف البنفسجي',
          description: 'يصل طرد غير متوقع إلى مكتب خالد يكشف تورط أقرب حلفائه في حادثة قديمة.',
          duration: '42 د',
          videoUrl: '',
          thumbnailUrl: '/src/assets/images/series_palace_drama_1798280560616.jpg',
          kind: 'episode',
          views: 61800,
          createdAt: Date.now() - 86400000 * 4,
        },
        {
          id: 'ep-103',
          number: 3,
          title: 'إعلان الحلقة الثالثة',
          description: 'مقطع تشويقي سريع لأهم مواجهات الحلقة القادمة.',
          duration: '01:45',
          videoUrl: '',
          thumbnailUrl: '/src/assets/images/series_hero_amethyst_1798280559684.jpg',
          kind: 'trailer',
          views: 48200,
          createdAt: Date.now() - 86400000 * 2,
        },
      ],
    },
    {
      id: 's-harim-aldubab',
      title: 'خلف الضباب',
      tagline: 'في أزقة المدينة القديمة، كل ظل يحمل شهادة لم تُروَ.',
      synopsis:
        'محقق هادئ يعود من إجازة طويلة للتحقيق في سلسلة ألغاز مرتبطة بقضايا أُغلقت قبل عشر سنوات. رحلة نفسية بوليسية مشبعة بالأجواء الليلية والمنعطفات المفاجئة.',
      genre: 'جريمة وغموض',
      year: 2026,
      rating: '8.9',
      status: 'مستمر',
      cast: ['كريم عبد الله', 'سلمى فهمي', 'زياد الشمري'],
      posterUrl: '/src/assets/images/series_noir_detective_1798280560051.jpg',
      bannerUrl: '/src/assets/images/series_noir_detective_1798280560051.jpg',
      featured: false,
      views: 132500,
      createdAt: Date.now() - 86400000 * 10,
      episodes: [
        {
          id: 'ep-201',
          number: 1,
          title: 'الشاهد الصامت',
          description: 'يُعثر على رسالة مختومة داخل مبنى مهجور تفتح باب التحقيق من جديد.',
          duration: '49 د',
          videoUrl: '',
          thumbnailUrl: '/src/assets/images/series_noir_detective_1798280560051.jpg',
          kind: 'episode',
          views: 68100,
          createdAt: Date.now() - 86400000 * 9,
        },
        {
          id: 'ep-202',
          number: 2,
          title: 'ممر الحجر',
          description: 'مطاردة ليلية تكشف عن شخصية غامضة كانت تراقب مسرح الجريمة.',
          duration: '44 د',
          videoUrl: '',
          thumbnailUrl: '/src/assets/images/series_noir_detective_1798280560051.jpg',
          kind: 'episode',
          views: 64400,
          createdAt: Date.now() - 86400000 * 5,
        },
      ],
    },
    {
      id: 's-qalaat-alrijal',
      title: 'حراس القلعة',
      tagline: 'ملحمة صحراوية عن العهد والوفاء حين تشتد الرياح.',
      synopsis:
        'في زمن تتشابك فيه التحالفات بين القلاع الصحراوية وطرق القوافل، يتولى شاب شجاع مهمة حماية سر قديم يجمع بين الشرف والبقاء. إنتاج تاريخي ضخم وتصوير سينمائي واسع.',
      genre: 'تاريخي وملحمي',
      year: 2025,
      rating: '9.3',
      status: 'مكتمل',
      cast: ['فهد الدوسري', 'غادة النجار', 'مهند قاسم'],
      posterUrl: '/src/assets/images/series_desert_epic_1798280560912.jpg',
      bannerUrl: '/src/assets/images/series_desert_epic_1798280560912.jpg',
      featured: false,
      views: 218900,
      createdAt: Date.now() - 86400000 * 14,
      episodes: [
        {
          id: 'ep-301',
          number: 1,
          title: 'راية الفجر',
          description: 'تصل القافلة الأخيرة إلى أسوار القلعة محملة بخبر يقلب هدوء المدينة.',
          duration: '52 د',
          videoUrl: '',
          thumbnailUrl: '/src/assets/images/series_desert_epic_1798280560912.jpg',
          kind: 'episode',
          views: 112000,
          createdAt: Date.now() - 86400000 * 13,
        },
        {
          id: 'ep-302',
          number: 2,
          title: 'عهد الجبال',
          description: 'اختبار صعب أمام مجلس الحكماء يضع الصداقات القديمة على المحك.',
          duration: '48 د',
          videoUrl: '',
          thumbnailUrl: '/src/assets/images/series_desert_epic_1798280560912.jpg',
          kind: 'episode',
          views: 106900,
          createdAt: Date.now() - 86400000 * 11,
        },
      ],
    },
    {
      id: 's-matar-alyasmin',
      title: 'شارع المطر',
      tagline: 'قصة دافئة عن اللقاءات التي تأتي في اللحظة غير المتوقعة.',
      synopsis:
        'في حي عريق بقلب وسط البلد، يلتقي عازف هادئ ومعمارية طموحة تحت مصابيح الشارع المبلل بالمطر. دراما رومانسية اجتماعية مفعمة بالموسيقى والحنين.',
      genre: 'رومانسي واجتماعي',
      year: 2025,
      rating: '8.6',
      status: 'مكتمل',
      cast: ['يوسف الشافعي', 'مريم عادل', 'نادر حسن'],
      posterUrl: '/src/assets/images/series_cairo_night_1798280559761.jpg',
      bannerUrl: '/src/assets/images/series_cairo_night_1798280559761.jpg',
      featured: false,
      views: 96400,
      createdAt: Date.now() - 86400000 * 18,
      episodes: [
        {
          id: 'ep-401',
          number: 1,
          title: 'تحت المظلة',
          description: 'لقاء عابر في ليلة ماطرة يبدأ بسوء تفاهم لطيف ويتحول إلى صداقة عميقة.',
          duration: '39 د',
          videoUrl: '',
          thumbnailUrl: '/src/assets/images/series_cairo_night_1798280559761.jpg',
          kind: 'episode',
          views: 54000,
          createdAt: Date.now() - 86400000 * 17,
        },
        {
          id: 'ep-402',
          number: 2,
          title: 'إيقاع المساء',
          description: 'مقطع مميز من أجمل مشاهد الحلقة الثانية في الشرفة القديمة.',
          duration: '03:12',
          videoUrl: '',
          thumbnailUrl: '/src/assets/images/series_cairo_night_1798280559761.jpg',
          kind: 'clip',
          views: 42400,
          createdAt: Date.now() - 86400000 * 15,
        },
      ],
    },
    {
      id: 's-saqf-almadina',
      title: 'أصدقاء السطح',
      tagline: 'مواقف يومية خفيفة وأحلام كبيرة تحت سماء المساء.',
      synopsis:
        'خمسة أصدقاء يجتمعون كل مساء على سطح مقهى مطل على المدينة لتخطيط مشاريعهم ومواجهة مفارقات الحياة والعمل بروح ساخرة وقريبة من القلب.',
      genre: 'كوميديا لايت',
      year: 2026,
      rating: '8.4',
      status: 'قريباً',
      cast: ['سعود الحربي', 'لينا الزهراني', 'بدر المطيري', 'دانا خالد'],
      posterUrl: '/src/assets/images/series_comedy_rooftop_1798280561067.jpg',
      bannerUrl: '/src/assets/images/series_comedy_rooftop_1798280561067.jpg',
      featured: false,
      views: 81700,
      createdAt: Date.now() - 86400000 * 3,
      episodes: [
        {
          id: 'ep-501',
          number: 1,
          title: 'الإعلان الرسمي للموسم الأول',
          description: 'نظرة أولى على أجواء المسلسل الكوميدي الجديد القادم قريباً.',
          duration: '02:05',
          videoUrl: '',
          thumbnailUrl: '/src/assets/images/series_comedy_rooftop_1798280561067.jpg',
          kind: 'trailer',
          views: 81700,
          createdAt: Date.now() - 86400000 * 3,
        },
      ],
    },
  ],
  lists: [
    {
      id: 'list-trending',
      title: 'الأكثر مشاهدة هذا الأسبوع',
      subtitle: 'الأعمال العربية التي يتصدر حديثها الجمهور حالياً.',
      seriesIds: ['s-layali-alward', 's-qalaat-alrijal', 's-harim-aldubab', 's-matar-alyasmin', 's-saqf-almadina'],
      order: 1,
    },
    {
      id: 'list-suspense',
      title: 'تشويق وإنتاجات ليلية',
      subtitle: 'دراما عميقة وألغاز متصاعدة لأمسيات هادئة.',
      seriesIds: ['s-harim-aldubab', 's-layali-alward', 's-qalaat-alrijal'],
      order: 2,
    },
    {
      id: 'list-light',
      title: 'رومانسية وكوميديا خفيفة',
      subtitle: 'حكايات دافئة ولمسات لطيفة تغيّر مزاج سهرتك.',
      seriesIds: ['s-matar-alyasmin', 's-saqf-almadina', 's-layali-alward'],
      order: 3,
    },
  ],
  updatedAt: Date.now(),
};

let catalogCache: CatalogData | null = null;

function loadCatalog(): CatalogData {
  if (catalogCache) return catalogCache;
  try {
    if (!fs.existsSync(CATALOG_FILE)) {
      saveCatalog(DEFAULT_CATALOG);
      return DEFAULT_CATALOG;
    }
    const raw = fs.readFileSync(CATALOG_FILE, 'utf8');
    const parsed = JSON.parse(raw) as CatalogData;
    if (!Array.isArray(parsed.series) || !Array.isArray(parsed.lists)) {
      saveCatalog(DEFAULT_CATALOG);
      return DEFAULT_CATALOG;
    }
    catalogCache = parsed;
    return parsed;
  } catch {
    return DEFAULT_CATALOG;
  }
}

function saveCatalog(data: CatalogData): void {
  data.updatedAt = Date.now();
  const tmp = `${CATALOG_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, CATALOG_FILE);
  catalogCache = data;
}

function readOwnerRecord(): OwnerAuthRecord | null {
  try {
    if (!fs.existsSync(OWNER_FILE)) return null;
    const parsed = JSON.parse(fs.readFileSync(OWNER_FILE, 'utf8')) as OwnerAuthRecord;
    if (typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function hashPassword(password: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { salt: actualSalt, hash: derived };
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyPassword(candidate: string): boolean {
  const envPass = (process.env.ADMIN_PASSWORD || '').trim();
  if (envPass) {
    const a = crypto.createHash('sha256').update(candidate).digest();
    const b = crypto.createHash('sha256').update(envPass).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const owner = readOwnerRecord();
  if (!owner) return false;
  const computed = hashPassword(candidate, owner.salt);
  return timingSafeHexEqual(computed.hash, owner.hash);
}

function createSignedToken(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const jti = crypto.randomBytes(12).toString('hex');
  const payload = Buffer.from(JSON.stringify({ role: 'owner', jti, exp: expiresAt })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

function verifySignedToken(token: string): { valid: boolean; jti?: string } {
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false };
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
  if (!timingSafeHexEqual(sigB64, expectedSig)) return { valid: false };
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      role?: string;
      jti?: string;
      exp?: number;
    };
    if (payload.role !== 'owner' || !payload.jti || !payload.exp) return { valid: false };
    if (Date.now() > payload.exp) return { valid: false };
    if (revokedTokenIds.has(payload.jti)) return { valid: false };
    return { valid: true, jti: payload.jti };
  } catch {
    return { valid: false };
  }
}

function extractBearer(req: Request): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    return token || null;
  }
  return null;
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

function cleanText(raw: unknown, maxLen = 400): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

// Simple login rate limiting (8 attempts / 15 min per IP)
const loginAttempts = new Map<string, number[]>();
function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const arr = (loginAttempts.get(ip) ?? []).filter((t) => now - t < windowMs);
  loginAttempts.set(ip, arr);
  return arr.length >= 8;
}
function recordFailedLogin(ip: string): void {
  const arr = loginAttempts.get(ip) ?? [];
  arr.push(Date.now());
  loginAttempts.set(ip, arr);
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'يلزم تسجيل الدخول كمالك أولاً.' });
    return;
  }
  const verified = verifySignedToken(token);
  if (!verified.valid) {
    res.status(401).json({ error: 'انتهت الجلسة أو الرمز غير صالح.' });
    return;
  }
  next();
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/x-m4v': '.m4v',
  'video/m4v': '.m4v',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/x-matroska': '.mkv',
};

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
};

const MAX_CHUNKED_UPLOAD_BYTES = 4 * 1024 * 1024 * 1024; // 4 GB for full-length 50m+ episodes
const CHUNK_SIZE_BYTES = 1 * 1024 * 1024; // 1 MB ultra-reliable mobile & reverse-proxy safe chunks
const UPLOADS_TMP_DIR = path.resolve(UPLOADS_DIR, '.chunks');
fs.mkdirSync(UPLOADS_TMP_DIR, { recursive: true });

interface ChunkUploadSession {
  id: string;
  ext: string;
  mime: string;
  totalSize: number;
  receivedBytes: number;
  tmpPath: string;
  finalFileName: string;
  createdAt: number;
}

const activeChunkUploads = new Map<string, ChunkUploadSession>();

function resolveSafeUploadExt(mimeType: string, rawFileName?: string): { ext: string; mime: string } | null {
  const cleanMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (MIME_TO_EXT[cleanMime]) {
    return { ext: MIME_TO_EXT[cleanMime], mime: cleanMime };
  }
  if (rawFileName && typeof rawFileName === 'string') {
    const ext = path.extname(rawFileName.trim()).toLowerCase();
    if (EXT_TO_MIME[ext]) {
      return { ext, mime: EXT_TO_MIME[ext] };
    }
  }
  return null;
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

function cleanupOldChunkUploads(): void {
  const cutoff = Date.now() - 6 * 60 * 60 * 1000;
  for (const [id, session] of activeChunkUploads.entries()) {
    if (session.createdAt < cutoff) {
      fs.unlink(session.tmpPath, () => undefined);
      activeChunkUploads.delete(id);
    }
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Capped HTTP Range streaming for video files (2 MB per 206 chunk) so long 50m–2h episodes
  // play smoothly and seek instantaneously without hitting reverse-proxy 32 MB response caps.
  const VIDEO_EXTS = new Set(['.mp4', '.m4v', '.webm', '.mov', '.mkv']);
  const OPTIMIZABLE_IMG_EXTS = new Set(['.png', '.jpg', '.jpeg']);
  const MAX_VIDEO_RANGE_BYTES = 2 * 1024 * 1024; // 2 MB (~16s of 720p HD per chunk)
  const pendingThumbJobs = new Set<string>();

  function queueWebpThumb(fileName: string, srcPath: string, thumbPath: string): void {
    if (pendingThumbJobs.has(fileName)) return;
    pendingThumbJobs.add(fileName);
    const tmpThumb = `${thumbPath}.tmp.webp`;
    execFile(
      'ffmpeg',
      ['-y', '-v', 'error', '-i', srcPath, '-vf', "scale='min(900,iw)':-2:flags=lanczos", '-c:v', 'libwebp', '-quality', '80', tmpThumb],
      { timeout: 15000 },
      (err) => {
        pendingThumbJobs.delete(fileName);
        if (!err && fs.existsSync(tmpThumb)) {
          fs.rename(tmpThumb, thumbPath, () => undefined);
        } else {
          fs.unlink(tmpThumb, () => undefined);
        }
      }
    );
  }

  app.get('/uploads/:filename', (req, res, next) => {
    const filename = req.params.filename;
    if (!filename || !/^[a-zA-Z0-9._-]+$/.test(filename)) {
      res.status(404).end();
      return;
    }
    const ext = path.extname(filename).toLowerCase();
    const filePath = path.resolve(UPLOADS_DIR, filename);
    if (!filePath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(404).end();
      return;
    }

    // Serve lightweight cached WebP for heavy PNG/JPG covers when supported
    if (OPTIMIZABLE_IMG_EXTS.has(ext) && String(req.headers.accept || '').includes('image/webp')) {
      const thumbPath = path.resolve(UPLOADS_THUMBS_DIR, `${filename}.webp`);
      if (thumbPath.startsWith(UPLOADS_THUMBS_DIR + path.sep)) {
        if (fs.existsSync(thumbPath)) {
          res.setHeader('Content-Type', 'image/webp');
          res.setHeader('Vary', 'Accept');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
          res.sendFile(thumbPath);
          return;
        }
        // Build cached WebP in background for future requests without delaying this one
        fs.stat(filePath, (e, s) => {
          if (!e && s.isFile() && s.size > 120 * 1024) {
            queueWebpThumb(filename, filePath, thumbPath);
          }
        });
      }
      next();
      return;
    }

    if (!VIDEO_EXTS.has(ext)) {
      next();
      return;
    }

    fs.stat(filePath, (statErr, stat) => {
      if (statErr || !stat.isFile()) {
        res.status(404).json({ error: 'ملف الفيديو غير موجود.' });
        return;
      }

      const fileSize = stat.size;
      const mimeType = EXT_TO_MIME[ext] || 'video/mp4';

      res.setHeader('Content-Type', mimeType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('Cache-Control', 'public, max-age=604800, no-transform');
      res.setHeader('Last-Modified', stat.mtime.toUTCString());

      if (req.method === 'HEAD') {
        res.setHeader('Content-Length', String(fileSize));
        res.status(200).end();
        return;
      }

      if (fileSize === 0) {
        res.setHeader('Content-Length', '0');
        res.status(200).end();
        return;
      }

      let start = 0;
      let end = Math.min(MAX_VIDEO_RANGE_BYTES - 1, fileSize - 1);
      const rangeHeader = req.headers.range;

      if (typeof rangeHeader === 'string' && rangeHeader.trim().startsWith('bytes=')) {
        const rangeSpec = rangeHeader.trim().slice(6).split(',')[0].trim();
        const match = /^(\d*)-(\d*)$/.exec(rangeSpec);
        if (!match || (match[1] === '' && match[2] === '')) {
          res.setHeader('Content-Range', `bytes */${fileSize}`);
          res.status(416).end();
          return;
        }
        if (match[1] === '') {
          // Suffix range: bytes=-N
          const suffix = Number(match[2]);
          if (!Number.isFinite(suffix) || suffix <= 0) {
            res.setHeader('Content-Range', `bytes */${fileSize}`);
            res.status(416).end();
            return;
          }
          start = Math.max(0, fileSize - Math.min(suffix, MAX_VIDEO_RANGE_BYTES));
          end = fileSize - 1;
        } else {
          start = Number(match[1]);
          if (!Number.isFinite(start) || start < 0 || start >= fileSize) {
            res.setHeader('Content-Range', `bytes */${fileSize}`);
            res.status(416).end();
            return;
          }
          const requestedEnd = match[2] !== '' ? Number(match[2]) : fileSize - 1;
          if (!Number.isFinite(requestedEnd) || requestedEnd < start) {
            res.setHeader('Content-Range', `bytes */${fileSize}`);
            res.status(416).end();
            return;
          }
          end = Math.min(requestedEnd, start + MAX_VIDEO_RANGE_BYTES - 1, fileSize - 1);
        }
      }

      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Content-Length', String(chunkSize));

      const stream = fs.createReadStream(filePath, { start, end });
      const cleanup = () => {
        if (!stream.destroyed) stream.destroy();
      };
      res.on('close', cleanup);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.status(500).end();
        } else {
          res.end();
        }
      });
      stream.pipe(res);
    });
  });

  // Safe static serving for user-uploaded images and non-video assets
  app.use(
    '/uploads',
    express.static(UPLOADS_DIR, {
      dotfiles: 'ignore',
      index: false,
      acceptRanges: true,
      maxAge: '7d',
      setHeaders: (res, filePath) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Accept-Ranges', 'bytes');
        const ext = path.extname(filePath).toLowerCase();
        if (EXT_TO_MIME[ext]) {
          res.setHeader('Content-Type', EXT_TO_MIME[ext]);
        }
      },
    })
  );

  app.use(express.json({ limit: '2mb' }));

  // Ensure JSON parse / payload errors on /api/* ALWAYS return JSON (never HTML)
  app.use((err: Error & { status?: number; type?: string }, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/')) {
      if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
        res.status(400).json({ error: 'صيغة البيانات المرسلة (JSON) غير صالحة.' });
        return;
      }
      if (err && err.type === 'entity.too.large') {
        res.status(413).json({ error: 'حجم البيانات المرسلة يتجاوز الحد المسموح.' });
        return;
      }
      const status = err?.status && err.status >= 400 && err.status < 600 ? err.status : 500;
      res.status(status).json({ error: 'حدث خطأ في معالجة الطلب على الخادم.' });
      return;
    }
    next(err);
  });

  // --- PUBLIC CATALOG & CLIENT CONFIG ROUTES ---
  app.get('/api/public/firebase-config', (_req, res) => {
    try {
      if (!fs.existsSync(FIREBASE_CONFIG_FILE)) {
        res.status(404).json({ error: 'إعدادات قاعدة البيانات غير متوفرة.' });
        return;
      }
      const raw = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_FILE, 'utf8')) as Record<string, unknown>;
      res.json({
        projectId: raw.projectId || '',
        appId: raw.appId || '',
        apiKey: raw.apiKey || '',
        authDomain: raw.authDomain || '',
        firestoreDatabaseId: raw.firestoreDatabaseId || '',
        storageBucket: raw.storageBucket || '',
        messagingSenderId: raw.messagingSenderId || '',
      });
    } catch {
      res.status(500).json({ error: 'تعذر قراءة إعدادات قاعدة البيانات.' });
    }
  });

  app.get('/api/catalog', (_req, res) => {
    const data = loadCatalog();
    res.json({
      series: data.series.map((s) => ({ ...s, episodes: sortEpisodes(s.episodes || []) })),
      lists: [...data.lists].sort((a, b) => a.order - b.order),
      updatedAt: data.updatedAt,
    });
  });

  app.post('/api/series/:id/view', (req, res) => {
    const data = loadCatalog();
    const series = data.series.find((s) => s.id === req.params.id);
    if (!series) {
      res.status(404).json({ error: 'المسلسل غير موجود.' });
      return;
    }
    const episodeId = typeof req.body?.episodeId === 'string' ? req.body.episodeId : null;
    series.views += 1;
    if (episodeId) {
      const ep = series.episodes.find((e) => e.id === episodeId);
      if (ep) ep.views += 1;
    }
    saveCatalog(data);
    res.json({ ok: true, views: series.views });
  });

  // --- ADMIN AUTH ROUTES ---
  app.get('/api/admin/status', (req, res) => {
    const envPass = Boolean((process.env.ADMIN_PASSWORD || '').trim());
    const owner = readOwnerRecord();
    const token = extractBearer(req);
    const authenticated = token ? verifySignedToken(token).valid : false;
    res.json({
      usingEnvPassword: envPass,
      configured: envPass || Boolean(owner),
      needsSetup: !envPass && !owner,
      authenticated,
    });
  });

  app.post('/api/admin/setup', (req, res) => {
    if ((process.env.ADMIN_PASSWORD || '').trim()) {
      res.status(403).json({ error: 'كلمة المرور مفعّلة عبر إعدادات الخادم (Secrets).' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 8) {
      res.status(400).json({ error: 'كلمة المرور يجب أن تكون 8 أحرف على الأقل.' });
      return;
    }
    const { salt, hash } = hashPassword(password);
    const record: OwnerAuthRecord = { salt, hash, updatedAt: Date.now() };
    try {
      // Atomic exclusive write prevents race-condition overwrites
      fs.writeFileSync(OWNER_FILE, JSON.stringify(record, null, 2), { flag: 'wx', encoding: 'utf8' });
    } catch {
      res.status(403).json({ error: 'تم إعداد حساب المالك مسبقاً.' });
      return;
    }
    const session = createSignedToken();
    res.status(201).json(session);
  });

  app.post('/api/admin/login', (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(ip)) {
      res.status(429).json({ error: 'محاولات كثيرة. انتظر 15 دقيقة ثم حاول مجدداً.' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!verifyPassword(password)) {
      recordFailedLogin(ip);
      res.status(401).json({ error: 'كلمة المرور غير صحيحة.' });
      return;
    }
    loginAttempts.delete(ip);
    const session = createSignedToken();
    res.json(session);
  });

  app.post('/api/admin/logout', (req, res) => {
    const token = extractBearer(req);
    if (token) {
      const verified = verifySignedToken(token);
      if (verified.jti) revokedTokenIds.add(verified.jti);
    }
    res.json({ ok: true });
  });

  app.post('/api/admin/change-password', requireAdmin, (req, res) => {
    if ((process.env.ADMIN_PASSWORD || '').trim()) {
      res.status(400).json({
        error: 'كلمة المرور الحالية تُدار عبر متغير البيئة ADMIN_PASSWORD في إعدادات المشروع.',
      });
      return;
    }
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!verifyPassword(currentPassword)) {
      res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة.' });
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل.' });
      return;
    }
    const { salt, hash } = hashPassword(newPassword);
    const tmp = `${OWNER_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ salt, hash, updatedAt: Date.now() }, null, 2), 'utf8');
    fs.renameSync(tmp, OWNER_FILE);
    res.json({ ok: true });
  });

  // --- PROTECTED ADMIN MEDIA UPLOAD (small direct upload + resumable 4MB chunked upload up to 4GB) ---
  app.post('/api/admin/upload/init', requireAdmin, (req, res) => {
    cleanupOldChunkUploads();
    const body = req.body || {};
    const fileNameRaw = typeof body.fileName === 'string' ? body.fileName : '';
    const mimeRaw = typeof body.mimeType === 'string' ? body.mimeType : '';
    const totalSize = Number(body.totalSize || 0);

    const resolvedType = resolveSafeUploadExt(mimeRaw, fileNameRaw);
    if (!resolvedType) {
      res.status(400).json({ error: 'صيغة الملف غير مدعومة. استخدم MP4 / WEBM / MOV / MKV / M4V أو صور JPG / PNG / WEBP.' });
      return;
    }
    if (!Number.isFinite(totalSize) || totalSize <= 0 || totalSize > MAX_CHUNKED_UPLOAD_BYTES) {
      res.status(413).json({ error: 'حجم الملف غير صالح أو يتجاوز الحد الأقصى (4 جيجابايت).' });
      return;
    }

    const uploadId = crypto.randomBytes(12).toString('hex');
    const finalFileName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${resolvedType.ext}`;
    const tmpPath = path.resolve(UPLOADS_TMP_DIR, `${uploadId}.part`);
    if (!tmpPath.startsWith(UPLOADS_TMP_DIR + path.sep)) {
      res.status(400).json({ error: 'مسار رفع غير صالح.' });
      return;
    }

    try {
      fs.writeFileSync(tmpPath, Buffer.alloc(0));
    } catch {
      res.status(500).json({ error: 'تعذر تهيئة مساحة الرفع على الخادم.' });
      return;
    }

    activeChunkUploads.set(uploadId, {
      id: uploadId,
      ext: resolvedType.ext,
      mime: resolvedType.mime,
      totalSize,
      receivedBytes: 0,
      tmpPath,
      finalFileName,
      createdAt: Date.now(),
    });

    res.status(201).json({ uploadId, chunkSize: CHUNK_SIZE_BYTES });
  });

  const handleChunkUpload = (req: Request, res: Response): void => {
    const uploadId = req.params.uploadId;
    if (!/^[a-f0-9]{24}$/.test(uploadId)) {
      res.status(400).json({ error: 'معرّف الرفع غير صالح.' });
      return;
    }
    const session = activeChunkUploads.get(uploadId);
    if (!session || !session.tmpPath.startsWith(UPLOADS_TMP_DIR + path.sep) || !fs.existsSync(session.tmpPath)) {
      res.status(404).json({ error: 'جلسة الرفع غير موجودة أو انتهت. أعد اختيار الملف.' });
      return;
    }
    const offset = Number(req.query.offset);
    if (!Number.isInteger(offset) || offset < 0 || offset > session.totalSize) {
      res.status(400).json({ error: 'إزاحة الجزء غير صالحة.' });
      return;
    }
    const chunkLimit = CHUNK_SIZE_BYTES + 2 * 1024 * 1024;
    const chunks: Buffer[] = [];
    let chunkBytes = 0;
    let finished = false;

    const fail = (status: number, msg: string) => {
      if (finished) return;
      finished = true;
      if (!res.headersSent) {
        res.status(status).json({ error: msg });
      }
    };

    req.on('data', (c: Buffer) => {
      if (finished) return;
      chunkBytes += c.length;
      if (chunkBytes > chunkLimit) {
        fail(413, 'حجم الجزء أكبر من المسموح.');
        req.destroy();
        return;
      }
      chunks.push(c);
    });

    req.on('aborted', () => {
      finished = true;
    });

    req.on('end', () => {
      if (finished) return;
      finished = true;
      try {
        const buffer = Buffer.concat(chunks);
        if (buffer.length === 0) {
          if (!res.headersSent) res.status(400).json({ error: 'الجزء المرفوع فارغ.' });
          return;
        }
        const fd = fs.openSync(session.tmpPath, 'r+');
        try {
          fs.writeSync(fd, buffer, 0, buffer.length, offset);
        } finally {
          fs.closeSync(fd);
        }
        session.receivedBytes = Math.max(session.receivedBytes, offset + buffer.length);
        if (!res.headersSent) {
          res.json({ ok: true, receivedBytes: session.receivedBytes, totalSize: session.totalSize });
        }
      } catch {
        if (!res.headersSent) {
          res.status(500).json({ error: 'تعذر حفظ جزء من الفيديو.' });
        }
      }
    });

    req.on('error', () => {
      fail(500, 'انقطع اتصال رفع الجزء.');
    });
  };

  app.put('/api/admin/upload/chunk/:uploadId', requireAdmin, handleChunkUpload);
  app.post('/api/admin/upload/chunk/:uploadId', requireAdmin, handleChunkUpload);

  app.post('/api/admin/upload/complete/:uploadId', requireAdmin, (req, res) => {
    const uploadId = req.params.uploadId;
    if (!/^[a-f0-9]{24}$/.test(uploadId)) {
      res.status(400).json({ error: 'معرّف الرفع غير صالح.' });
      return;
    }
    const session = activeChunkUploads.get(uploadId);
    if (!session) {
      res.status(404).json({ error: 'جلسة الرفع غير موجودة.' });
      return;
    }
    const finalPath = path.resolve(UPLOADS_DIR, session.finalFileName);
    if (!finalPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'مسار الملف النهائي غير صالح.' });
      return;
    }
    try {
      const stat = fs.statSync(session.tmpPath);
      if (stat.size < session.totalSize) {
        res.status(400).json({ error: 'لم تكتمل أجزاء الملف بعد، أعد المحاولة.' });
        return;
      }
      fs.renameSync(session.tmpPath, finalPath);
      activeChunkUploads.delete(uploadId);
      res.status(201).json({
        url: `/uploads/${session.finalFileName}`,
        size: stat.size,
        mime: session.mime,
      });
    } catch {
      res.status(500).json({ error: 'تعذر إنهاء وحفظ ملف الفيديو.' });
    }
  });

  app.delete('/api/admin/upload/:uploadId', requireAdmin, (req, res) => {
    const uploadId = req.params.uploadId;
    const session = activeChunkUploads.get(uploadId);
    if (session) {
      fs.unlink(session.tmpPath, () => undefined);
      activeChunkUploads.delete(uploadId);
    }
    res.json({ ok: true });
  });

  app.post('/api/admin/upload', requireAdmin, (req, res) => {
    const rawName = typeof req.headers['x-file-name'] === 'string' ? decodeURIComponent(req.headers['x-file-name']) : '';
    const resolvedType = resolveSafeUploadExt(String(req.headers['content-type'] || ''), rawName);
    if (!resolvedType) {
      res.status(400).json({ error: 'نوع الملف غير مدعوم. استخدم JPG/PNG/WEBP أو MP4/WEBM/MOV/MKV.' });
      return;
    }
    const declaredLen = Number(req.headers['content-length'] || 0);
    if (declaredLen > MAX_UPLOAD_BYTES) {
      res.status(413).json({ error: 'للملفات الكبيرة استخدم الرفع المجزأ التلقائي من لوحة الإدارة.' });
      return;
    }

    const fileName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${resolvedType.ext}`;
    const resolvedPath = path.resolve(UPLOADS_DIR, fileName);
    if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'مسار غير صالح.' });
      return;
    }

    const out = fs.createWriteStream(resolvedPath);
    let received = 0;
    let aborted = false;

    req.on('data', (chunk: Buffer) => {
      received += chunk.length;
      if (received > MAX_UPLOAD_BYTES && !aborted) {
        aborted = true;
        out.destroy();
        fs.unlink(resolvedPath, () => undefined);
        res.status(413).json({ error: 'حجم الملف يتجاوز حد الرفع المباشر.' });
        req.destroy();
      }
    });

    req.pipe(out);

    out.on('finish', () => {
      if (!aborted) {
        res.status(201).json({ url: `/uploads/${fileName}`, size: received, mime: resolvedType.mime });
      }
    });

    out.on('error', () => {
      if (!aborted) {
        aborted = true;
        fs.unlink(resolvedPath, () => undefined);
        res.status(500).json({ error: 'تعذر حفظ الملف على الخادم.' });
      }
    });
  });

  // --- PROTECTED ADMIN CATALOG CRUD ---
  app.get('/api/admin/catalog', requireAdmin, (_req, res) => {
    const data = loadCatalog();
    res.json({
      series: data.series.map((s) => ({ ...s, episodes: sortEpisodes(s.episodes || []) })),
      lists: [...data.lists].sort((a, b) => a.order - b.order),
      updatedAt: data.updatedAt,
    });
  });

  app.post('/api/admin/series', requireAdmin, (req, res) => {
    const data = loadCatalog();
    const body = req.body || {};
    const title = cleanText(body.title, 120);
    if (!title) {
      res.status(400).json({ error: 'عنوان المسلسل مطلوب.' });
      return;
    }
    const statusRaw = body.status;
    const status: SeriesItem['status'] =
      statusRaw === 'مكتمل' || statusRaw === 'قريباً' ? statusRaw : 'مستمر';
    const featured = Boolean(body.featured);
    if (featured) {
      data.series.forEach((s) => {
        s.featured = false;
      });
    }
    const posterUrl = isSafeUrlInput(body.posterUrl);
    const bannerUrl = isSafeUrlInput(body.bannerUrl) || posterUrl;
    const newSeries: SeriesItem = {
      id: `s-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      title,
      tagline: cleanText(body.tagline, 200),
      synopsis: cleanText(body.synopsis, 1200),
      genre: cleanText(body.genre, 60) || 'دراما عربية',
      year: Number(body.year) >= 1950 && Number(body.year) <= 2100 ? Number(body.year) : new Date().getFullYear(),
      rating: cleanText(body.rating, 10) || '8.5',
      status,
      cast: Array.isArray(body.cast)
        ? body.cast.map((c: unknown) => cleanText(c, 60)).filter(Boolean).slice(0, 12)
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
        if (body.listIds.includes(list.id) && !list.seriesIds.includes(newSeries.id)) {
          list.seriesIds.unshift(newSeries.id);
        }
      });
    }
    saveCatalog(data);
    res.status(201).json(newSeries);
  });

  app.put('/api/admin/series/:id', requireAdmin, (req, res) => {
    const data = loadCatalog();
    const target = data.series.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'المسلسل غير موجود.' });
      return;
    }
    const body = req.body || {};
    if (typeof body.title === 'string' && cleanText(body.title, 120)) target.title = cleanText(body.title, 120);
    if (body.tagline !== undefined) target.tagline = cleanText(body.tagline, 200);
    if (body.synopsis !== undefined) target.synopsis = cleanText(body.synopsis, 1200);
    if (body.genre !== undefined) target.genre = cleanText(body.genre, 60) || target.genre;
    if (Number(body.year) >= 1950 && Number(body.year) <= 2100) target.year = Number(body.year);
    if (body.rating !== undefined) target.rating = cleanText(body.rating, 10) || target.rating;
    if (body.status === 'مستمر' || body.status === 'مكتمل' || body.status === 'قريباً') {
      target.status = body.status;
    }
    if (Array.isArray(body.cast)) {
      target.cast = body.cast.map((c: unknown) => cleanText(c, 60)).filter(Boolean).slice(0, 12);
    }
    if (body.posterUrl !== undefined) target.posterUrl = isSafeUrlInput(body.posterUrl);
    if (body.bannerUrl !== undefined) target.bannerUrl = isSafeUrlInput(body.bannerUrl) || target.posterUrl;
    if (typeof body.featured === 'boolean') {
      if (body.featured) {
        data.series.forEach((s) => {
          s.featured = false;
        });
      }
      target.featured = body.featured;
    }
    if (Array.isArray(body.listIds)) {
      data.lists.forEach((list) => {
        const shouldContain = body.listIds.includes(list.id);
        const contains = list.seriesIds.includes(target.id);
        if (shouldContain && !contains) list.seriesIds.push(target.id);
        if (!shouldContain && contains) {
          list.seriesIds = list.seriesIds.filter((id) => id !== target.id);
        }
      });
    }
    saveCatalog(data);
    res.json(target);
  });

  app.delete('/api/admin/series/:id', requireAdmin, (req, res) => {
    const data = loadCatalog();
    const before = data.series.length;
    data.series = data.series.filter((s) => s.id !== req.params.id);
    if (data.series.length === before) {
      res.status(404).json({ error: 'المسلسل غير موجود.' });
      return;
    }
    data.lists.forEach((list) => {
      list.seriesIds = list.seriesIds.filter((id) => id !== req.params.id);
    });
    saveCatalog(data);
    res.json({ ok: true });
  });

  // Episodes / Clips CRUD
  app.post('/api/admin/series/:seriesId/episodes', requireAdmin, (req, res) => {
    const data = loadCatalog();
    const series = data.series.find((s) => s.id === req.params.seriesId);
    if (!series) {
      res.status(404).json({ error: 'المسلسل غير موجود.' });
      return;
    }
    const body = req.body || {};
    const title = cleanText(body.title, 150);
    if (!title) {
      res.status(400).json({ error: 'عنوان الحلقة أو المقطع مطلوب.' });
      return;
    }
    const kind: Episode['kind'] =
      body.kind === 'clip' || body.kind === 'trailer' ? body.kind : 'episode';
    const nextNum = Number(body.number) > 0 ? Number(body.number) : series.episodes.length + 1;
    const ep: Episode = {
      id: `ep-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      number: nextNum,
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
    saveCatalog(data);
    res.status(201).json(ep);
  });

  app.post('/api/admin/series/:seriesId/episodes/reorder', requireAdmin, (req, res) => {
    const data = loadCatalog();
    const series = data.series.find((s) => s.id === req.params.seriesId);
    if (!series) {
      res.status(404).json({ error: 'المسلسل غير موجود.' });
      return;
    }
    const orderedIds = Array.isArray(req.body?.orderedIds)
      ? req.body.orderedIds.filter((id: unknown): id is string => typeof id === 'string')
      : [];
    if (orderedIds.length === 0) {
      res.status(400).json({ error: 'قائمة الترتيب مطلوبة.' });
      return;
    }
    const byId = new Map(series.episodes.map((e) => [e.id, e]));
    const countsByKind: Record<Episode['kind'], number> = { episode: 0, clip: 0, trailer: 0 };
    const nextList: Episode[] = [];
    for (const id of orderedIds) {
      const ep = byId.get(id);
      if (!ep) continue;
      countsByKind[ep.kind] += 1;
      ep.number = countsByKind[ep.kind];
      nextList.push(ep);
      byId.delete(id);
    }
    for (const ep of byId.values()) {
      countsByKind[ep.kind] += 1;
      ep.number = countsByKind[ep.kind];
      nextList.push(ep);
    }
    series.episodes = sortEpisodes(nextList);
    saveCatalog(data);
    res.json({ ok: true, episodes: series.episodes });
  });

  app.put('/api/admin/series/:seriesId/episodes/:epId', requireAdmin, (req, res) => {
    const data = loadCatalog();
    const series = data.series.find((s) => s.id === req.params.seriesId);
    const ep = series?.episodes.find((e) => e.id === req.params.epId);
    if (!series || !ep) {
      res.status(404).json({ error: 'المقطع غير موجود.' });
      return;
    }
    const body = req.body || {};
    if (typeof body.title === 'string' && cleanText(body.title, 150)) ep.title = cleanText(body.title, 150);
    if (body.description !== undefined) ep.description = cleanText(body.description, 600);
    if (body.duration !== undefined) ep.duration = cleanText(body.duration, 24) || ep.duration;
    if (Number(body.number) > 0) ep.number = Number(body.number);
    if (body.videoUrl !== undefined) ep.videoUrl = isSafeUrlInput(body.videoUrl);
    if (body.thumbnailUrl !== undefined) ep.thumbnailUrl = isSafeUrlInput(body.thumbnailUrl);
    if (body.kind === 'episode' || body.kind === 'clip' || body.kind === 'trailer') ep.kind = body.kind;
    series.episodes = sortEpisodes(series.episodes);
    saveCatalog(data);
    res.json(ep);
  });

  app.delete('/api/admin/series/:seriesId/episodes/:epId', requireAdmin, (req, res) => {
    const data = loadCatalog();
    const series = data.series.find((s) => s.id === req.params.seriesId);
    if (!series) {
      res.status(404).json({ error: 'المسلسل غير موجود.' });
      return;
    }
    series.episodes = series.episodes.filter((e) => e.id !== req.params.epId);
    saveCatalog(data);
    res.json({ ok: true });
  });

  // Curated Lists CRUD
  app.post('/api/admin/lists', requireAdmin, (req, res) => {
    const data = loadCatalog();
    const body = req.body || {};
    const title = cleanText(body.title, 120);
    if (!title) {
      res.status(400).json({ error: 'اسم القائمة مطلوب.' });
      return;
    }
    const list: CuratedList = {
      id: `list-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      title,
      subtitle: cleanText(body.subtitle, 220),
      seriesIds: Array.isArray(body.seriesIds)
        ? body.seriesIds.filter((id: unknown) => typeof id === 'string')
        : [],
      order: data.lists.length + 1,
    };
    data.lists.push(list);
    saveCatalog(data);
    res.status(201).json(list);
  });

  app.put('/api/admin/lists/:id', requireAdmin, (req, res) => {
    const data = loadCatalog();
    const list = data.lists.find((l) => l.id === req.params.id);
    if (!list) {
      res.status(404).json({ error: 'القائمة غير موجودة.' });
      return;
    }
    const body = req.body || {};
    if (typeof body.title === 'string' && cleanText(body.title, 120)) list.title = cleanText(body.title, 120);
    if (body.subtitle !== undefined) list.subtitle = cleanText(body.subtitle, 220);
    if (Array.isArray(body.seriesIds)) {
      list.seriesIds = body.seriesIds.filter((id: unknown) => typeof id === 'string');
    }
    if (typeof body.order === 'number') list.order = body.order;
    saveCatalog(data);
    res.json(list);
  });

  app.delete('/api/admin/lists/:id', requireAdmin, (req, res) => {
    const data = loadCatalog();
    data.lists = data.lists.filter((l) => l.id !== req.params.id);
    data.lists
      .sort((a, b) => a.order - b.order)
      .forEach((l, idx) => {
        l.order = idx + 1;
      });
    saveCatalog(data);
    res.json({ ok: true });
  });

  // Guarantee NO unknown /api/* route ever falls through to HTML / SPA fallback
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'المسار المطلوب غير موجود.' });
  });

  // Dedicated standalone Admin HTML page (not linked from visitor site)
  const adminHtmlPath = path.resolve(__dirname, 'public', 'admin.html');
  app.get(['/admin', '/admin/', '/admin.html'], (_req, res) => {
    if (fs.existsSync(adminHtmlPath)) {
      res.sendFile(adminHtmlPath);
      return;
    }
    const distAdmin = path.resolve(__dirname, 'dist', 'admin.html');
    if (fs.existsSync(distAdmin)) {
      res.sendFile(distAdmin);
      return;
    }
    res.status(404).send('Admin page not found');
  });

  // Mount Vite middleware in dev, or static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Remo server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
