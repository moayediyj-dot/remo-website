import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { CatalogResponse, CuratedList, Episode, SeriesItem, WatchProgressItem } from '../types/sahar';
import { db, handleFirestoreError, OperationType } from './firebase';
import { sortEpisodes } from './saharHelpers';

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;

function isValidId(id: string): boolean {
  return id.length >= 1 && id.length <= 128 && VALID_ID_RE.test(id);
}

function toMillis(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return Date.now();
}

export async function loadCatalogFromFirestore(): Promise<CatalogResponse | null> {
  const seriesPath = 'series';
  try {
    const seriesSnap = await getDocs(query(collection(db, seriesPath), limit(50)));
    if (seriesSnap.empty) return null;

    const seriesItems: SeriesItem[] = await Promise.all(
      seriesSnap.docs.map(async (sDoc) => {
        const d = sDoc.data();
        const epPath = `series/${sDoc.id}/episodes`;
        let episodes: Episode[] = [];
        try {
          const epSnap = await getDocs(
            query(collection(db, 'series', sDoc.id, 'episodes'), orderBy('number', 'asc'), limit(200)),
          );
          episodes = epSnap.docs.map((eDoc) => {
            const ed = eDoc.data();
            const kind: Episode['kind'] =
              ed.kind === 'clip' || ed.kind === 'trailer' ? ed.kind : 'episode';
            return {
              id: eDoc.id,
              number: typeof ed.number === 'number' ? ed.number : 1,
              title: typeof ed.title === 'string' ? ed.title : '',
              description: typeof ed.description === 'string' ? ed.description : '',
              duration: typeof ed.duration === 'string' ? ed.duration : '—',
              videoUrl: typeof ed.videoUrl === 'string' ? ed.videoUrl : '',
              thumbnailUrl: typeof ed.thumbnailUrl === 'string' ? ed.thumbnailUrl : '',
              kind,
              views: typeof ed.views === 'number' ? ed.views : 0,
              createdAt: toMillis(ed.createdAt),
            };
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, epPath);
        }

        const status: SeriesItem['status'] =
          d.status === 'مكتمل' || d.status === 'قريباً' ? d.status : 'مستمر';

        return {
          id: sDoc.id,
          title: typeof d.title === 'string' ? d.title : '',
          tagline: typeof d.tagline === 'string' ? d.tagline : '',
          synopsis: typeof d.synopsis === 'string' ? d.synopsis : '',
          genre: typeof d.genre === 'string' ? d.genre : 'دراما عربية',
          year: typeof d.year === 'number' ? d.year : new Date().getFullYear(),
          rating: typeof d.rating === 'string' ? d.rating : '8.5',
          status,
          cast: Array.isArray(d.cast)
            ? d.cast.filter((c): c is string => typeof c === 'string').slice(0, 20)
            : [],
          posterUrl: typeof d.posterUrl === 'string' ? d.posterUrl : '',
          bannerUrl: typeof d.bannerUrl === 'string' ? d.bannerUrl : '',
          featured: Boolean(d.featured),
          views: typeof d.views === 'number' ? d.views : 0,
          episodes: sortEpisodes(episodes),
          createdAt: toMillis(d.createdAt),
        };
      }),
    );

    const listsPath = 'lists';
    let lists: CuratedList[] = [];
    try {
      const listsSnap = await getDocs(
        query(collection(db, listsPath), orderBy('order', 'asc'), limit(30)),
      );
      lists = listsSnap.docs.map((lDoc) => {
        const ld = lDoc.data();
        return {
          id: lDoc.id,
          title: typeof ld.title === 'string' ? ld.title : '',
          subtitle: typeof ld.subtitle === 'string' ? ld.subtitle : '',
          seriesIds: Array.isArray(ld.seriesIds)
            ? ld.seriesIds.filter((x): x is string => typeof x === 'string').slice(0, 50)
            : [],
          order: typeof ld.order === 'number' ? ld.order : 0,
        };
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, listsPath);
    }

    seriesItems.sort((a, b) => b.createdAt - a.createdAt);
    return {
      series: seriesItems,
      lists: lists.sort((a, b) => a.order - b.order),
      updatedAt: Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, seriesPath);
  }
}

export async function loadUserWatchlist(uid: string): Promise<string[]> {
  if (!isValidId(uid)) return [];
  const path = `users/${uid}/watchlist`;
  try {
    const snap = await getDocs(query(collection(db, 'users', uid, 'watchlist'), limit(100)));
    return snap.docs.map((d) => d.id);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function addUserWatchlist(uid: string, seriesId: string): Promise<void> {
  if (!isValidId(uid) || !isValidId(seriesId)) return;
  const path = `users/${uid}/watchlist/${seriesId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'watchlist', seriesId), {
      userId: uid,
      seriesId,
      addedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function removeUserWatchlist(uid: string, seriesId: string): Promise<void> {
  if (!isValidId(uid) || !isValidId(seriesId)) return;
  const path = `users/${uid}/watchlist/${seriesId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'watchlist', seriesId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function loadUserProgress(uid: string): Promise<WatchProgressItem[]> {
  if (!isValidId(uid)) return [];
  const path = `users/${uid}/progress`;
  try {
    const snap = await getDocs(query(collection(db, 'users', uid, 'progress'), limit(50)));
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          seriesId: typeof data.seriesId === 'string' ? data.seriesId : d.id,
          episodeId: typeof data.episodeId === 'string' ? data.episodeId : '',
          updatedAt: toMillis(data.updatedAt),
        };
      })
      .filter((x) => x.episodeId)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveUserProgress(
  uid: string,
  seriesId: string,
  episodeId: string,
  existsAlready: boolean,
): Promise<void> {
  if (!isValidId(uid) || !isValidId(seriesId) || !isValidId(episodeId)) return;
  const path = `users/${uid}/progress/${seriesId}`;
  const ref = doc(db, 'users', uid, 'progress', seriesId);
  try {
    if (existsAlready) {
      await updateDoc(ref, {
        episodeId,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        userId: uid,
        seriesId,
        episodeId,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, existsAlready ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}
