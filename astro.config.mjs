import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import { unified } from "@astrojs/markdown-remark";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeRaw from "rehype-raw";
import { visit } from "unist-util-visit";
import path from "node:path";
import { readFileSync } from "node:fs";
import { cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { imageSize } from "image-size";
import { fileURLToPath } from "node:url";
import { remarkRemoveDocumentTitle, remarkUnwrapCurrencyMath, rehypeTranslationKeys } from "./src/lib/bilingual-segments.mjs";
import { rehypeInjectTranslations } from "./src/lib/bilingual-render.mjs";
import { assetRights, rehypeAssetRights, remarkSlideExamples } from "./src/lib/asset-rights.mjs";

const rawBase = process.env.SITE_BASE;
const BASE_PATH = rawBase === undefined ? "/cs329z-reader" : rawBase === "/" ? "" : rawBase.replace(/\/+$/, "");
const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const contentRoot = path.join(projectRoot, "src", "content", "wiki");
const upstreamAssetRoot = path.join(projectRoot, "public", "upstream");
const sourceLock = JSON.parse(readFileSync(path.join(projectRoot, "content", "source-lock.json"), "utf8"));
const sourceIndex = JSON.parse(readFileSync(path.join(projectRoot, "src", "content", "source-index.json"), "utf8"));
const upstreamFiles = new Set(sourceIndex.files ?? []);
const upstreamDirectories = new Set(["", ...(sourceIndex.directories ?? [])]);

function upstreamUrl(kind, sourceId, suffix) {
  const encodedPath = sourceId.split("/").filter(Boolean).map(encodeURIComponent).join("/");
  return `https://github.com/${sourceLock.repository}/${kind}/${sourceLock.commit}${encodedPath ? `/${encodedPath}` : ""}${suffix}`;
}

function wikiUrlFromId(id) {
  const normalized = id.replaceAll("\\", "/").replace(/^\.\//, "");
  const withoutExtension = normalized.replace(/\.mdx?$/i, "");
  const routePath = withoutExtension
    .toLowerCase()
    .split("/")
    .map((segment) => segment.replaceAll(".", "-"))
    .join("/");
  const route = /(^|\/)readme$/i.test(routePath)
    ? routePath.replace(/(^|\/)readme$/i, "") || "overview"
    : routePath;
  return `${BASE_PATH}/book/${route.replace(/\/$/, "")}/`;
}

function rewriteWikiLink(sourceId, url) {
  if (typeof url !== "string") return url;
  if (url.startsWith("/book/")) {
    const splitIndex = [url.indexOf("#"), url.indexOf("?")].filter((index) => index >= 0).sort((a, b) => a - b)[0] ?? url.length;
    const pathname = url.slice(0, splitIndex).split("/").map((segment) => segment.replaceAll(".", "-")).join("/");
    return `${BASE_PATH}${pathname}${url.slice(splitIndex)}`;
  }
  if (url.startsWith("/upstream/")) return `${BASE_PATH}${url}`;
  if (/^(?:[a-z]+:|\/\/|#|\/)/i.test(url)) return url;

  const hashIndex = url.indexOf("#");
  const queryIndex = url.indexOf("?");
  const splitIndex = [hashIndex, queryIndex].filter((index) => index >= 0).sort((a, b) => a - b)[0] ?? url.length;
  const pathname = url.slice(0, splitIndex);
  const suffix = url.slice(splitIndex);
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return url;
  }
  const targetId = path.posix.normalize(path.posix.join(path.posix.dirname(sourceId), decodedPath));
  const normalizedTarget = targetId === "." ? "" : targetId;

  if (/\.mdx?$/i.test(decodedPath)) {
    if (!upstreamFiles.has(normalizedTarget)) {
      console.warn(`[wiki-link] Missing Markdown target ${sourceId} → ${normalizedTarget}.`);
      return url;
    }
    return `${wikiUrlFromId(normalizedTarget)}${suffix}`;
  }

  if (upstreamFiles.has(normalizedTarget)) {
    if (/^(?:resources|examples)\//i.test(normalizedTarget)) return `${BASE_PATH}/upstream/${normalizedTarget}${suffix}`;
    return upstreamUrl("blob", normalizedTarget, suffix);
  }

  if (upstreamDirectories.has(normalizedTarget)) return upstreamUrl("tree", normalizedTarget, suffix);
  console.warn(`[wiki-link] Missing upstream target ${sourceId} → ${normalizedTarget || decodedPath}.`);
  return url;
}

function remarkWikiLinks() {
  return (tree, file) => {
    const filePath = file.history?.at(-1) ?? file.path;
    if (!filePath) return;
    const sourceId = path.relative(contentRoot, filePath).replaceAll("\\", "/");
    visit(tree, ["link", "image"], (node) => { node.url = rewriteWikiLink(sourceId, node.url); });
  };
}

function rehypeWikiLinks() {
  return (tree, file) => {
    const filePath = file.history?.at(-1) ?? file.path;
    if (!filePath) return;
    const sourceId = path.relative(contentRoot, filePath).replaceAll("\\", "/");
    visit(tree, "element", (node) => {
      if (node.tagName === "a" && typeof node.properties.href === "string") {
        node.properties.href = rewriteWikiLink(sourceId, node.properties.href);
      }
      if (node.tagName === "img" && typeof node.properties.src === "string") {
        node.properties.src = rewriteWikiLink(sourceId, node.properties.src);
      }
    });
  };
}

function rehypeUpstreamImages() {
  return (tree, file) => {
    const filePath = file.history?.at(-1) ?? file.path;
    const sourceId = filePath ? path.relative(contentRoot, filePath).replaceAll("\\", "/") : "unknown source";
    visit(tree, "element", (node) => {
      if (node.tagName !== "img" || typeof node.properties.src !== "string") return;
      const sourceUrl = node.properties.src;
      const pathname = sourceUrl.split(/[?#]/, 1)[0];
      const localPath = pathname.startsWith(`${BASE_PATH}/`) ? pathname.slice(BASE_PATH.length) : pathname;
      if (!localPath.startsWith("/upstream/")) return;

      let assetPath;
      try {
        assetPath = decodeURIComponent(localPath.slice("/upstream/".length));
        const dimensions = imageSize(readFileSync(path.join(upstreamAssetRoot, assetPath)));
        node.properties.width = dimensions.width;
        node.properties.height = dimensions.height;
        node.properties.loading = "lazy";
        node.properties.decoding = "async";
        if (/\.gif$/i.test(pathname)) {
          node.properties["data-animated-src"] = sourceUrl;
          node.properties.src = sourceUrl.replace(/\.gif(?=[?#]|$)/i, ".poster.webp");
        }
      } catch (error) {
        console.warn(`[wiki-image] Could not read ${sourceId} → ${assetPath ?? pathname}.`, error);
      }
    });
  };
}

export default defineConfig({
  site: "https://brucelcz.com",
  base: BASE_PATH || "/",
  integrations: [mdx(), {
    name: "asset-rights",
    hooks: {
      "astro:build:setup": ({ vite }) => {
        vite.environments.client.build.copyPublicDir = false;
      },
      "astro:build:done": async ({ dir }) => {
        const output = fileURLToPath(dir);
        const publicRoot = path.join(projectRoot, "public");
        await cp(publicRoot, output, {
          recursive: true,
          filter: (file) => {
            const relative = path.relative(publicRoot, file).replaceAll("\\", "/");
            if (/^upstream\.(?:staging|previous)-/.test(relative)) return false;
            // Translations are baked into the HTML at build time; the JSON
            // payloads (build inputs) no longer need to ship in dist/.
            if (relative === "translations" || relative.startsWith("translations/")) return false;
            return !relative.startsWith("upstream/") || !Object.hasOwn(assetRights.linkOnly, relative.slice("upstream/".length));
          },
        });
        const notices = path.join(output, "licenses");
        await mkdir(notices, { recursive: true });
        await Promise.all([
          cp(path.join(projectRoot, "node_modules/@fontsource/source-sans-3/LICENSE"), path.join(notices, "source-sans-3.txt")),
          cp(path.join(projectRoot, "node_modules/katex/LICENSE"), path.join(notices, "katex.txt")),
          cp(path.join(projectRoot, "node_modules/pagefind/LICENSE"), path.join(notices, "pagefind"), { recursive: true }),
        ]);
        async function prefixPageUrls(directory) {
          if (!BASE_PATH) return;
          const escapedBase = BASE_PATH.slice(1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const prefixPattern = new RegExp(`\\b(href|src|data-translation-url|data-animated-src)="\\/(?!\\/|${escapedBase}(?:\\/|"))`, "g");
          for (const entry of await readdir(directory, { withFileTypes: true })) {
            const file = path.join(directory, entry.name);
            if (entry.isDirectory()) await prefixPageUrls(file);
            else if (entry.name.endsWith(".html")) {
              const html = await readFile(file, "utf8");
              const updated = html.replace(prefixPattern, `$1="${BASE_PATH}/`);
              await writeFile(file, updated);
            }
          }
        }
        await prefixPageUrls(output);
      },
    },
  }],
  markdown: {
    processor: unified({
      remarkPlugins: [remarkGfm, remarkMath, remarkUnwrapCurrencyMath, remarkRemoveDocumentTitle, remarkSlideExamples, remarkWikiLinks],
      rehypePlugins: [rehypeRaw, rehypeWikiLinks, rehypeKatex, rehypeTranslationKeys, rehypeAssetRights, rehypeUpstreamImages, () => rehypeInjectTranslations({
        projectRoot,
        routesBySourceId: new Map(
          (sourceIndex.documents ?? []).map((record) => [
            String(record.id).replace(/\.md$/i, "").toLowerCase(),
            record.route,
          ]),
        ),
      })],
    }),
    shikiConfig: {
      themes: { light: "github-light" },
    },
  },
});
