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
};

export const progressKey = "cs329z-reader-progress";
export const returnKey = "cs329z-reader-return";
export const bilingualPrefKey = "cs329z-reader-bilingual";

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

export function readReturnPlace(): ReaderProgress | null {
  try {
    const value = sessionStorage.getItem(returnKey);
    return value ? (JSON.parse(value) as ReaderProgress) : null;
  } catch {
    return null;
  }
}
