export type DocumentRecord = {
  id: string;
  route: string;
  title: string;
  category: string;
  excerpt: string;
  readingTime: string;
  sourceUrl: string;
  courseCode: string | null;
};

export type ReaderProgress = {
  route: string;
  title: string;
  headingId: string;
  headingText: string;
  updatedAt: number;
  /** Furthest scroll progress for this route, 0–1. */
  ratio?: number;
  /** True once the reader has essentially reached the end of the article. */
  completed?: boolean;
};

export type ReaderLangMode = "en" | "bilingual" | "zh";
export const READER_LANG_MODES: ReaderLangMode[] = ["en", "bilingual", "zh"];

export const progressKey = "cs329z-reader-progress";
export const progressMapKey = "cs329z-reader-progress-map-v1";
export const returnKey = "cs329z-reader-return";
export const bilingualPrefKey = "cs329z-reader-bilingual";
export const langPrefKey = "cs329z-reader-lang";

export function readLangPref(): ReaderLangMode {
  try {
    const value = localStorage.getItem(langPrefKey);
    if (value === "en" || value === "bilingual" || value === "zh") return value;
    // Migrate the previous on/off bilingual preference.
    return localStorage.getItem(bilingualPrefKey) === "on" ? "bilingual" : "en";
  } catch {
    return "en";
  }
}

export function writeLangPref(mode: ReaderLangMode): void {
  try {
    localStorage.setItem(langPrefKey, mode);
    localStorage.setItem(bilingualPrefKey, mode === "en" ? "off" : "on");
  } catch {
    // Reading remains available when browser storage is disabled or full.
  }
}

export function readBilingualPref(): boolean {
  try {
    return localStorage.getItem(bilingualPrefKey) === "on";
  } catch {
    return false;
  }
}

export function writeBilingualPref(enabled: boolean): void {
  try {
    localStorage.setItem(bilingualPrefKey, enabled ? "on" : "off");
  } catch {
    // Reading remains available when browser storage is disabled or full.
  }
}

export function readProgress(): ReaderProgress | null {
  try {
    const value = localStorage.getItem(progressKey);
    return value ? (JSON.parse(value) as ReaderProgress) : null;
  } catch {
    return null;
  }
}

export function writeProgress(progress: ReaderProgress): void {
  try {
    localStorage.setItem(progressKey, JSON.stringify(progress));
  } catch {
    // Reading remains available when browser storage is disabled or full.
  }
}

export function readProgressMap(): Record<string, ReaderProgress> {
  try {
    const raw = localStorage.getItem(progressMapKey);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, ReaderProgress>;
      if (parsed && typeof parsed === "object") return parsed;
    }
  } catch {
    return {};
  }
  // Seed from the legacy single-slot progress so existing readers keep history.
  const legacy = readProgress();
  if (legacy?.route) return { [legacy.route]: legacy };
  return {};
}

export function writeProgressMapEntry(progress: ReaderProgress): void {
  try {
    const map = readProgressMap();
    const existing = map[progress.route];
    const ratio = Math.max(existing?.ratio ?? 0, progress.ratio ?? 0);
    map[progress.route] = {
      ...progress,
      ratio,
      completed: Boolean(existing?.completed || progress.completed || ratio >= 0.98),
    };
    localStorage.setItem(progressMapKey, JSON.stringify(map));
  } catch {
    // Reading remains available when browser storage is disabled or full.
  }
}

export function getProgressForRoute(route: string): ReaderProgress | undefined {
  return readProgressMap()[route];
}

export function getRecentProgress(limit = 3): ReaderProgress[] {
  return Object.values(readProgressMap())
    .filter((item) => item && typeof item.updatedAt === "number" && item.route)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, limit);
}

export function readReturnPlace(): ReaderProgress | null {
  try {
    const value = sessionStorage.getItem(returnKey);
    return value ? (JSON.parse(value) as ReaderProgress) : null;
  } catch {
    return null;
  }
}
