import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  Bookmark,
  Check,
  Clapperboard,
  Home,
  Info,
  ListVideo,
  LogIn,
  LogOut,
  Play,
  Search,
  SearchX,
  X,
} from 'lucide-react';
import { CatalogResponse, Episode, SeriesItem, WatchProgressItem } from './types/sahar';
import { fetchJsonSafe, formatViews, matchesSearch, safeMediaUrl } from './lib/saharHelpers';
import { auth, googleProvider } from './lib/firebase';
import {
  addUserWatchlist,
  loadCatalogFromFirestore,
  loadUserProgress,
  loadUserWatchlist,
  removeUserWatchlist,
  saveUserProgress,
} from './lib/firestoreData';
import { SeriesCard } from './components/SeriesCard';
import { SeriesDetailModal } from './components/SeriesDetailModal';
import { VideoPlayerModal } from './components/VideoPlayerModal';

type VisitorTab = 'home' | 'series' | 'lists' | 'watchlist';

const WATCHLIST_KEY = 'sahar_watchlist_v1';
const CONTINUE_KEY = 'sahar_continue_v1';
const CATALOG_CACHE_KEY = 'remo_catalog_cache_v1';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [catalog, setCatalog] = useState<CatalogResponse | null>(() => {
    const cached = readJson<CatalogResponse | null>(CATALOG_CACHE_KEY, null);
    return cached && Array.isArray(cached.series) && cached.series.length > 0 ? cached : null;
  });
  const [loading, setLoading] = useState<boolean>(() => {
    const cached = readJson<CatalogResponse | null>(CATALOG_CACHE_KEY, null);
    return !(cached && Array.isArray(cached.series) && cached.series.length > 0);
  });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<VisitorTab>('home');
  const [selectedGenre, setSelectedGenre] = useState<string>('الكل');
  const [sortBy, setSortBy] = useState<'latest' | 'rating' | 'views'>('latest');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [watchlistIds, setWatchlistIds] = useState<string[]>(() => readJson(WATCHLIST_KEY, []));
  const [continueItems, setContinueItems] = useState<WatchProgressItem[]>(() => readJson(CONTINUE_KEY, []));
  const [activeSeries, setActiveSeries] = useState<SeriesItem | null>(null);
  const [playingPair, setPlayingPair] = useState<{ series: SeriesItem; episode: Episode } | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const continueItemsRef = useRef<WatchProgressItem[]>(continueItems);

  useEffect(() => {
    continueItemsRef.current = continueItems;
  }, [continueItems]);

  useEffect(() => {
    return onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthReady(true);
    });
  }, []);

  // Sync personal watchlist & continue-watching from Firestore when signed in
  useEffect(() => {
    if (!authReady || !currentUser) return;
    let cancelled = false;
    (async () => {
      try {
        const [cloudWatchlist, cloudProgress] = await Promise.all([
          loadUserWatchlist(currentUser.uid),
          loadUserProgress(currentUser.uid),
        ]);
        if (cancelled) return;
        setWatchlistIds(cloudWatchlist);
        setContinueItems(cloudProgress);
      } catch {
        // Keep local state if cloud read fails temporarily
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, currentUser]);

  const fetchCatalog = useCallback(async () => {
    const applyCatalog = (data: CatalogResponse) => {
      setCatalog(data);
      try {
        localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(data));
      } catch {}
    };

    try {
      setLoadError(null);

      // 1) Primary: Edge-cached /api/catalog (handles 100k+ visitors with minimal DB load)
      const apiRes = await fetchJsonSafe<CatalogResponse>('/api/catalog');
      if (apiRes.ok && apiRes.data && Array.isArray(apiRes.data.series) && apiRes.data.series.length > 0) {
        applyCatalog(apiRes.data);
        return;
      }

      // 2) Secondary: Edge-cached static catalog snapshot
      const fallbackRes = await fetchJsonSafe<CatalogResponse>('/catalog-fallback.json');
      if (
        fallbackRes.ok &&
        fallbackRes.data &&
        Array.isArray(fallbackRes.data.series) &&
        fallbackRes.data.series.length > 0
      ) {
        applyCatalog(fallbackRes.data);
        return;
      }

      // 3) Tertiary: Direct Firestore read only if edge endpoints are unavailable
      try {
        const cloudCatalog = await loadCatalogFromFirestore();
        if (cloudCatalog && cloudCatalog.series.length > 0) {
          applyCatalog(cloudCatalog);
          return;
        }
      } catch {
        // Ignore if offline
      }

      setCatalog((prev) => {
        if (!prev) setLoadError('تعذر تحميل المسلسلات حالياً. يرجى المحاولة بعد قليل.');
        return prev;
      });
    } catch {
      setCatalog((prev) => {
        if (!prev) setLoadError('تعذر الاتصال بالخادم حالياً.');
        return prev;
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCatalog();
  }, [fetchCatalog]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        setSearchOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 60);
      } else if (e.key === 'Escape' && searchOpen) {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [searchOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(WATCHLIST_KEY, JSON.stringify(watchlistIds));
    } catch {}
  }, [watchlistIds]);

  useEffect(() => {
    try {
      localStorage.setItem(CONTINUE_KEY, JSON.stringify(continueItems));
    } catch {}
  }, [continueItems]);

  const seriesList = catalog?.series ?? [];
  const curatedLists = catalog?.lists ?? [];

  const heroSeries = useMemo(() => {
    return seriesList.find((s) => s.featured) ?? seriesList[0] ?? null;
  }, [seriesList]);

  const genres = useMemo(() => {
    const set = new Set<string>(['الكل']);
    seriesList.forEach((s) => {
      if (s.genre) set.add(s.genre);
    });
    return Array.from(set);
  }, [seriesList]);

  const filteredCatalog = useMemo(() => {
    const list = seriesList.filter(
      (s) => selectedGenre === 'الكل' || s.genre === selectedGenre
    );
    if (sortBy === 'rating') {
      return [...list].sort((a, b) => Number(b.rating) - Number(a.rating));
    }
    if (sortBy === 'views') {
      return [...list].sort((a, b) => b.views - a.views);
    }
    return [...list].sort((a, b) => b.createdAt - a.createdAt);
  }, [seriesList, selectedGenre, sortBy]);

  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    return seriesList.filter((s) =>
      matchesSearch(searchQuery, [
        s.title,
        s.tagline,
        s.synopsis,
        s.genre,
        ...s.cast,
        ...s.episodes.map((e) => e.title),
      ])
    );
  }, [seriesList, searchQuery]);

  const watchlistSeries = useMemo(
    () => seriesList.filter((s) => watchlistIds.includes(s.id)),
    [seriesList, watchlistIds]
  );

  const continueResolved = useMemo(() => {
    return continueItems
      .map((item) => {
        const s = seriesList.find((x) => x.id === item.seriesId);
        const ep = s?.episodes.find((e) => e.id === item.episodeId);
        return s && ep ? { series: s, episode: ep } : null;
      })
      .filter((x): x is { series: SeriesItem; episode: Episode } => Boolean(x))
      .slice(0, 6);
  }, [continueItems, seriesList]);

  const handleToggleWatchlist = useCallback(
    (seriesId: string) => {
      let adding = false;
      setWatchlistIds((prev) => {
        if (prev.includes(seriesId)) {
          adding = false;
          return prev.filter((id) => id !== seriesId);
        }
        adding = true;
        return [seriesId, ...prev];
      });
      if (currentUser) {
        const req = adding
          ? addUserWatchlist(currentUser.uid, seriesId)
          : removeUserWatchlist(currentUser.uid, seriesId);
        req.catch(() => undefined);
      }
    },
    [currentUser],
  );

  const handleOpenSeries = useCallback((series: SeriesItem) => {
    setActiveSeries(series);
  }, []);

  const handlePlayEpisode = useCallback(
    (series: SeriesItem, episode: Episode) => {
      const existsAlready = continueItemsRef.current.some((x) => x.seriesId === series.id);
      setActiveSeries(null);
      setPlayingPair({ series, episode });
      setContinueItems((prev) =>
        [
          { seriesId: series.id, episodeId: episode.id, updatedAt: Date.now() },
          ...prev.filter((x) => x.seriesId !== series.id),
        ].slice(0, 10),
      );

      if (currentUser) {
        saveUserProgress(currentUser.uid, series.id, episode.id, existsAlready).catch(
          () => undefined,
        );
      }

      // Increment view counter safely on backend
      fetch(`/api/series/${encodeURIComponent(series.id)}/view`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ episodeId: episode.id }),
      }).catch(() => undefined);
    },
    [currentUser],
  );

  const handleSignIn = useCallback(async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch {
      setAuthError('تعذّر تسجيل الدخول. تأكد من السماح بالنوافذ المنبثقة ثم حاول مجدداً.');
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthError(null);
    try {
      await signOut(auth);
      setWatchlistIds(readJson(WATCHLIST_KEY, []));
      setContinueItems(readJson(CONTINUE_KEY, []));
    } catch {
      setAuthError('تعذّر تسجيل الخروج حالياً.');
    }
  }, []);

  const navItems: { id: VisitorTab; label: string; icon: typeof Home }[] = [
    { id: 'home', label: 'الرئيسية', icon: Home },
    { id: 'series', label: 'المسلسلات', icon: Clapperboard },
    { id: 'lists', label: 'القوائم', icon: ListVideo },
    { id: 'watchlist', label: 'قائمتي', icon: Bookmark },
  ];

  const heroBanner = heroSeries ? safeMediaUrl(heroSeries.bannerUrl || heroSeries.posterUrl) : '';

  return (
    <div className="min-h-screen bg-[#06040d] text-[#f5f2fa] pb-20 lg:pb-12">
      {/* Top Bar Contract: Brand — 4 nav links — 1 search action (ZERO admin links) */}
      <header
        className={`fixed top-0 right-0 left-0 z-30 h-16 transition-colors duration-200 ${
          scrolled || activeTab !== 'home'
            ? 'border-b border-white/[0.08] bg-[#06040d]/96'
            : 'bg-gradient-to-b from-[#06040d]/92 via-[#06040d]/50 to-transparent'
        }`}
      >
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-8 px-5 lg:px-10">
          {/* Zone 1: Brand wordmark */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('home');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#b56bff] rounded-lg"
          >
            <img
              src="/assets/remo-logo.webp"
              alt="Remo"
              width={36}
              height={36}
              decoding="async"
              className="h-9 w-9 shrink-0 rounded-xl object-cover"
            />
            <span
              className="text-xl font-bold tracking-tight text-white leading-none"
              dir="ltr"
            >
              Remo
            </span>
          </button>

          {/* Zone 2: 4 clean single-line nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium" aria-label="التنقل الرئيسي">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
                    active
                      ? 'text-white border-b-2 border-[#b56bff]'
                      : 'text-white/65 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action (Search) */}
          <button
            type="button"
            onClick={() => {
              setSearchOpen(true);
              setTimeout(() => searchInputRef.current?.focus(), 60);
            }}
            aria-label="بحث في المسلسلات"
            className="flex h-10 items-center gap-2 rounded-xl border border-white/12 bg-white/[0.05] px-3.5 text-xs font-medium text-white/85 hover:border-[#b56bff]/60 hover:bg-white/[0.1] transition-colors whitespace-nowrap shrink-0"
          >
            <Search className="h-4 w-4" />
            <span className="hidden sm:inline">ابحث</span>
          </button>
        </div>
      </header>

      {/* Loading & Error states */}
      {loading ? (
        <div className="mx-auto max-w-[1440px] space-y-10 px-5 pt-28 lg:px-10">
          <div className="h-[420px] w-full animate-pulse rounded-3xl bg-white/[0.04]" />
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="aspect-[3/4] animate-pulse rounded-2xl bg-white/[0.04]" />
            ))}
          </div>
        </div>
      ) : loadError ? (
        <div className="mx-auto max-w-md px-6 pt-36 text-center">
          <p className="text-base font-semibold text-white">{loadError}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              fetchCatalog();
            }}
            className="mt-5 rounded-xl bg-[#7a22e0] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#8c32f0]"
          >
            إعادة المحاولة
          </button>
        </div>
      ) : (
        <>
          {/* HOME VIEW */}
          {activeTab === 'home' && (
            <div className="space-y-14">
              {/* Hero Spotlight */}
              {heroSeries && (
                <section className="relative flex min-h-[78vh] w-full items-end overflow-hidden bg-[#06040d] pt-24">
                  {heroBanner && (
                    <img
                      src={heroBanner}
                      alt={heroSeries.title}
                      fetchPriority="high"
                      decoding="async"
                      className="absolute inset-0 h-full w-full object-cover object-center"
                    />
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06040d] via-[#06040d]/55 to-[#06040d]/25" />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-l from-[#06040d]/92 via-[#06040d]/45 to-transparent" />
                  <div className="pointer-events-none absolute -bottom-24 right-0 h-80 w-80 bg-[radial-gradient(circle,rgba(122,34,224,0.28),transparent_68%)]" />

                  <div className="relative mx-auto w-full max-w-[1440px] px-5 pb-14 lg:px-10 lg:pb-20">
                    <div className="max-w-2xl animate-sahar-in">
                      <p className="flex flex-wrap items-center gap-2 text-xs font-medium text-white/75">
                        <span className="text-[#d4a5ff]">مختارات Remo</span>
                        <span aria-hidden="true">·</span>
                        <span>{heroSeries.genre}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{heroSeries.year}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{heroSeries.rating} / 10</span>
                        <span aria-hidden="true">·</span>
                        <span>{heroSeries.status}</span>
                      </p>

                      <h1
                        className="mt-3 text-4xl sm:text-6xl font-bold leading-[1.15] text-white [text-wrap:balance]"
                        style={{ fontFamily: '"Reem Kufi", "IBM Plex Sans Arabic", sans-serif' }}
                      >
                        {heroSeries.title}
                      </h1>

                      <p className="mt-4 text-sm sm:text-base leading-relaxed text-white/80 line-clamp-3">
                        {heroSeries.tagline || heroSeries.synopsis}
                      </p>

                      <div className="mt-7 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            if (heroSeries.episodes[0]) {
                              handlePlayEpisode(heroSeries, heroSeries.episodes[0]);
                            } else {
                              setActiveSeries(heroSeries);
                            }
                          }}
                          className="inline-flex h-12 items-center gap-2.5 rounded-xl bg-gradient-to-l from-[#7a22e0] to-[#9b45f5] px-7 text-sm font-semibold text-white shadow-xl shadow-[#7a22e0]/35 hover:brightness-110 active:scale-[0.98] transition-all"
                        >
                          <Play className="h-4 w-4 fill-white" />
                          <span>شاهد الآن</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setActiveSeries(heroSeries)}
                          className="inline-flex h-12 items-center gap-2 rounded-xl border border-white/18 bg-[#120d21]/85 px-5 text-sm font-medium text-white hover:bg-[#1e1535] transition-colors"
                        >
                          <Info className="h-4 w-4" />
                          <span>التفاصيل والحلقات</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleWatchlist(heroSeries.id)}
                          aria-label="إضافة لقائمتي"
                          className={`inline-flex h-12 w-12 items-center justify-center rounded-xl border transition-colors ${
                            watchlistIds.includes(heroSeries.id)
                              ? 'border-[#b56bff] bg-[#7a22e0]/35 text-white'
                              : 'border-white/18 bg-[#120d21]/85 text-white hover:bg-[#1e1535]'
                          }`}
                        >
                          {watchlistIds.includes(heroSeries.id) ? (
                            <Check className="h-5 w-5 text-[#e2c2ff]" />
                          ) : (
                            <Bookmark className="h-5 w-5" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              <div className="mx-auto max-w-[1440px] space-y-14 px-5 lg:px-10">
                {/* Continue Watching row */}
                {continueResolved.length > 0 && (
                  <section className="space-y-4">
                    <h2 className="text-xl font-bold text-white">تابع المشاهدة</h2>
                    <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar snap-x">
                      {continueResolved.map(({ series, episode }) => {
                        const t = safeMediaUrl(episode.thumbnailUrl || series.bannerUrl || series.posterUrl);
                        return (
                          <button
                            key={series.id}
                            type="button"
                            onClick={() => handlePlayEpisode(series, episode)}
                            className="group w-[260px] sm:w-[290px] shrink-0 snap-start overflow-hidden rounded-2xl border border-white/[0.08] bg-[#100b1d] text-right hover:border-[#b56bff]/55 transition-all"
                          >
                            <div className="relative aspect-video w-full overflow-hidden bg-black">
                              {t && (
                                <img
                                  src={t}
                                  alt={episode.title}
                                  loading="lazy"
                                  decoding="async"
                                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.04]"
                                />
                              )}
                              <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#7a22e0]/90 text-white">
                                  <Play className="h-4 w-4 fill-white mr-[-1px]" />
                                </span>
                              </div>
                            </div>
                            <div className="p-3.5">
                              <p className="truncate text-xs text-[#cfa4ff]">{series.title}</p>
                              <p className="mt-0.5 truncate text-sm font-semibold text-white">
                                الحلقة {episode.number}: {episode.title}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Curated Lists from Backend */}
                {curatedLists.map((list) => {
                  const items = list.seriesIds
                    .map((id) => seriesList.find((s) => s.id === id))
                    .filter((s): s is SeriesItem => Boolean(s));
                  if (items.length === 0) return null;
                  return (
                    <section key={list.id} className="space-y-4 cv-auto">
                      <div>
                        <h2 className="text-xl sm:text-2xl font-bold text-white">{list.title}</h2>
                        {list.subtitle && (
                          <p className="mt-1 text-xs sm:text-sm text-white/55">{list.subtitle}</p>
                        )}
                      </div>
                      <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar snap-x">
                        {items.map((series, idx) => (
                          <div key={series.id} className="w-[175px] sm:w-[210px] lg:w-[225px] shrink-0 snap-start">
                            <SeriesCard
                              series={series}
                              inWatchlist={watchlistIds.includes(series.id)}
                              onOpen={handleOpenSeries}
                              onToggleWatchlist={handleToggleWatchlist}
                              index={idx}
                            />
                          </div>
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          )}

          {/* SERIES CATALOG VIEW */}
          {activeTab === 'series' && (
            <div className="mx-auto max-w-[1440px] space-y-8 px-5 pt-24 lg:px-10 animate-sahar-in">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-bold text-white">مكتبة المسلسلات</h1>
                  <p className="mt-1 text-sm text-white/60">
                    تصفّح جميع الأعمال العربية حسب التصنيف أو الأعلى تقييماً.
                  </p>
                </div>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'latest' | 'rating' | 'views')}
                  className="h-10 self-start rounded-xl border border-white/12 bg-[#110c20] px-3.5 text-xs font-medium text-white focus:border-[#b56bff] focus:outline-none"
                >
                  <option value="latest">الأحدث</option>
                  <option value="rating">الأعلى تقييماً</option>
                  <option value="views">الأكثر مشاهدة</option>
                </select>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                {genres.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setSelectedGenre(g)}
                    className={`rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      selectedGenre === g
                        ? 'bg-[#7a22e0] text-white'
                        : 'bg-white/[0.05] text-white/70 hover:bg-white/[0.1] hover:text-white'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>

              {filteredCatalog.length === 0 ? (
                <div className="rounded-3xl border border-dashed border-white/15 py-20 text-center text-sm text-white/55">
                  لا توجد مسلسلات في هذا التصنيف حالياً.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5">
                  {filteredCatalog.map((series, idx) => (
                    <SeriesCard
                      key={series.id}
                      series={series}
                      inWatchlist={watchlistIds.includes(series.id)}
                      onOpen={setActiveSeries}
                      onToggleWatchlist={handleToggleWatchlist}
                      index={idx}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* LISTS VIEW */}
          {activeTab === 'lists' && (
            <div className="mx-auto max-w-[1440px] space-y-12 px-5 pt-24 lg:px-10 animate-sahar-in">
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold text-white">القوائم المختارة</h1>
                <p className="mt-1 text-sm text-white/60">
                  مجموعات مرتّبة تساعدك في اختيار سهرتك القادمة بسرعة.
                </p>
              </div>
              {curatedLists.map((list) => {
                const items = list.seriesIds
                  .map((id) => seriesList.find((s) => s.id === id))
                  .filter((s): s is SeriesItem => Boolean(s));
                if (items.length === 0) return null;
                return (
                  <section key={list.id} className="space-y-4">
                    <div>
                      <h2 className="text-xl font-bold text-white">{list.title}</h2>
                      <p className="mt-0.5 text-xs text-white/55">
                        {list.subtitle} · <span className="font-mono tabular-nums">{items.length}</span> أعمال
                      </p>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                      {items.map((series, idx) => (
                        <SeriesCard
                          key={series.id}
                          series={series}
                          inWatchlist={watchlistIds.includes(series.id)}
                          onOpen={setActiveSeries}
                          onToggleWatchlist={handleToggleWatchlist}
                          index={idx}
                        />
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {/* WATCHLIST VIEW */}
          {activeTab === 'watchlist' && (
            <div className="mx-auto max-w-[1440px] space-y-8 px-5 pt-24 lg:px-10 animate-sahar-in">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-bold text-white">قائمتي</h1>
                  <p className="mt-1 text-sm text-white/60">
                    المسلسلات التي حفظتها لتعود إليها في أي وقت.
                  </p>
                </div>

                {authReady && (
                  <div className="flex flex-col sm:items-end gap-1.5">
                    {currentUser ? (
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-white/70 truncate max-w-[180px]">
                          {currentUser.displayName || currentUser.email}
                        </span>
                        <button
                          type="button"
                          onClick={handleSignOut}
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.05] px-3.5 text-xs font-medium text-white hover:bg-white/[0.1] transition-colors"
                        >
                          <LogOut className="h-3.5 w-3.5" />
                          <span>خروج</span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={handleSignIn}
                        className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#b56bff]/45 bg-[#7a22e0]/20 px-4 text-xs font-semibold text-white hover:bg-[#7a22e0]/35 disabled:opacity-50 transition-colors"
                      >
                        <LogIn className="h-4 w-4 text-[#d6adff]" />
                        <span>{authBusy ? 'جارٍ الدخول...' : 'حفظ قائمتي بحساب Google'}</span>
                      </button>
                    )}
                    {authError && <p className="text-[11px] text-rose-300">{authError}</p>}
                  </div>
                )}
              </div>
              {watchlistSeries.length === 0 ? (
                <div className="rounded-3xl border border-dashed border-white/15 py-20 text-center">
                  <Bookmark className="mx-auto mb-3 h-8 w-8 text-[#b56bff]" />
                  <p className="text-sm font-semibold text-white">قائمتك فارغة حالياً</p>
                  <p className="mt-1 text-xs text-white/55">
                    اضغط أيقونة الحفظ على أي مسلسل ليظهر هنا مباشرة.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('series')}
                    className="mt-5 rounded-xl bg-[#7a22e0] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#8c32f0]"
                  >
                    استعراض المسلسلات
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-5">
                  {watchlistSeries.map((series, idx) => (
                    <SeriesCard
                      key={series.id}
                      series={series}
                      inWatchlist={true}
                      onOpen={setActiveSeries}
                      onToggleWatchlist={handleToggleWatchlist}
                      index={idx}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Search Overlay */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto bg-[#06040d]/97 p-5"
          onClick={() => setSearchOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="البحث"
        >
          <div className="mx-auto max-w-4xl pt-6 sm:pt-12" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#b56bff]" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث عن مسلسل، ممثل، تصنيف، أو عنوان حلقة..."
                  className="h-14 w-full rounded-2xl border border-white/15 bg-white/[0.05] pr-12 pl-4 text-base text-white placeholder:text-white/45 focus:border-[#b56bff] focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="إغلاق البحث"
                className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/12 bg-white/[0.04] text-white hover:bg-white/[0.1]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-8">
              {!searchQuery.trim() ? (
                <p className="text-center text-sm text-white/45">
                  اكتب اسم أي مسلسل أو تصنيف للبحث الفوري.
                </p>
              ) : searchResults.length === 0 ? (
                <div className="py-16 text-center">
                  <SearchX className="mx-auto mb-3 h-8 w-8 text-[#b56bff]" />
                  <p className="text-sm text-white/70">لا توجد نتائج مطابقة لـ «{searchQuery}»</p>
                </div>
              ) : (
                <div className="space-y-4">
                  <p className="text-xs text-white/55 font-mono tabular-nums">
                    {searchResults.length} نتيجة · {formatViews(searchResults.reduce((a, b) => a + b.views, 0))} مشاهدة
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                    {searchResults.map((series, idx) => (
                      <SeriesCard
                        key={series.id}
                        series={series}
                        inWatchlist={watchlistIds.includes(series.id)}
                        onOpen={(s) => {
                          setSearchOpen(false);
                          setActiveSeries(s);
                        }}
                        onToggleWatchlist={handleToggleWatchlist}
                        index={idx}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="تنقل الجوال"
        className="md:hidden fixed right-0 bottom-0 left-0 z-30 border-t border-white/[0.08] bg-[#090612]/97 pb-safe"
      >
        <div className="grid grid-cols-4 h-[58px] items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
                  active ? 'text-[#c992ff]' : 'text-white/55'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[10px] font-medium whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      <SeriesDetailModal
        series={activeSeries}
        inWatchlist={activeSeries ? watchlistIds.includes(activeSeries.id) : false}
        onClose={() => setActiveSeries(null)}
        onToggleWatchlist={handleToggleWatchlist}
        onPlayEpisode={handlePlayEpisode}
      />

      <VideoPlayerModal
        series={playingPair?.series ?? null}
        episode={playingPair?.episode ?? null}
        onClose={() => setPlayingPair(null)}
        onSelectEpisode={(ep) => {
          if (playingPair) handlePlayEpisode(playingPair.series, ep);
        }}
      />

      {/* Quiet minimal footer — NO admin link */}
      <footer className="mt-16 border-t border-white/[0.06] py-8 text-center text-xs text-white/40">
        Remo · جميع الحقوق محفوظة © {new Date().getFullYear()}
      </footer>
    </div>
  );
}
