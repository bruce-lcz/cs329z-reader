import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  translationFilePathForRoute,
  translationUrlForRoute,
} from "./bilingual-segments.mjs";

const projectRoot = process.cwd();
const translationsRoot = path.join(projectRoot, "public", "translations");

export function hasTranslation(route: string): boolean {
  return existsSync(translationFilePathForRoute(projectRoot, route));
}

export function getTranslationUrl(route: string): string {
  return translationUrlForRoute(route);
}

const titleZhCache = new Map<string, string | undefined>();

export function getTranslationTitleZh(route: string): string | undefined {
  if (titleZhCache.has(route)) return titleZhCache.get(route);
  let titleZh: string | undefined;
  try {
    const filePath = translationFilePathForRoute(projectRoot, route);
    if (existsSync(filePath)) {
      const payload = JSON.parse(readFileSync(filePath, "utf8")) as { titleZh?: string };
      titleZh = payload.titleZh?.trim() || undefined;
    }
  } catch {
    titleZh = undefined;
  }
  titleZhCache.set(route, titleZh);
  return titleZh;
}

let allTitlesCache: Map<string, string> | undefined;

export function getAllTranslationTitles(): Map<string, string> {
  if (allTitlesCache) return allTitlesCache;
  const titles = new Map<string, string>();
  try {
    const manifestPath = path.join(translationsRoot, "manifest.json");
    if (existsSync(manifestPath)) {
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
        documents?: { route?: string; titleZh?: string }[];
      };
      for (const doc of manifest.documents ?? []) {
        if (doc.route && doc.titleZh?.trim()) titles.set(doc.route, doc.titleZh.trim());
      }
    }
  } catch {
    // Titles remain in English when the manifest is unavailable.
  }
  allTitlesCache = titles;
  return titles;
}

export function getTranslatedRoutes(): Set<string> {
  const routes = new Set<string>();
  if (!existsSync(translationsRoot)) return routes;

  function walk(dir: string, relDir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const nextRel = relDir ? `${relDir}/${entry.name}` : entry.name;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, nextRel);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      if (nextRel === "manifest.json") continue;

      const slug = nextRel.replace(/\.json$/i, "");
      routes.add(`/book/${slug}/`);
    }
  }

  walk(translationsRoot, "");
  return routes;
}
