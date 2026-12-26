export interface Episode {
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

export interface SeriesItem {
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

export interface CuratedList {
  id: string;
  title: string;
  subtitle: string;
  seriesIds: string[];
  order: number;
}

export interface CatalogResponse {
  series: SeriesItem[];
  lists: CuratedList[];
  updatedAt: number;
}

export interface WatchProgressItem {
  seriesId: string;
  episodeId: string;
  updatedAt: number;
}
