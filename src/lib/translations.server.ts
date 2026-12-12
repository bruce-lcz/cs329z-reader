import { existsSync, readdirSync } from "node:fs";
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
