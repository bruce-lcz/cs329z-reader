import { createHash } from "node:crypto";
import path from "node:path";

export const SKIP_SUBTREE_TAGS = new Set([
  "pre",
  "code",
  "script",
  "style",
  "svg",
  "math",
  "kbd",
  "noscript",
]);

export const BLOCK_STOP_TAGS = new Set([
  "ul",
  "ol",
  "pre",
  "table",
  "blockquote",
  "details",
  "figure",
  "hr",
  "div",
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
]);

export function remarkRemoveDocumentTitle() {
  return (tree) => {
    const titleIndex = tree.children.findIndex(
      (node) => node.type === "heading" && node.depth === 1,
    );
    if (titleIndex !== -1) tree.children.splice(titleIndex, 1);
  };
}

export function isKatexNode(node) {
  if (!node || node.type !== "element") return false;
  const className = node.properties?.className;
  if (Array.isArray(className)) {
    return className.includes("katex") || className.includes("katex-display");
  }
  if (typeof className === "string") {
    return /\bkatex(?:-display)?\b/.test(className);
  }
  return false;
}

export function extractElementText(node, { stopAtBlocks = false } = {}) {
  let text = "";
  let codeCount = 0;
  let mathCount = 0;

  function walk(child, isRoot) {
    if (!child) return;
    if (child.type === "text") {
      text += child.value ?? "";
      return;
    }
    if (child.type !== "element") {
      if (Array.isArray(child.children)) {
        for (const grand of child.children) walk(grand, false);
      }
      return;
    }

    const tag = child.tagName?.toLowerCase() ?? "";
    if (!isRoot) {
      if (tag === "br") {
        text += " ";
        return;
      }
      if (tag === "img") {
        return;
      }
      if (isKatexNode(child)) {
        text += `[[M${mathCount++}]]`;
        return;
      }
      if (tag === "code") {
        text += `[[C${codeCount++}]]`;
        return;
      }
      if (SKIP_SUBTREE_TAGS.has(tag)) {
        return;
      }
      if (stopAtBlocks && BLOCK_STOP_TAGS.has(tag)) {
        return;
      }
    }

    if (Array.isArray(child.children)) {
      for (const grand of child.children) walk(grand, false);
    }
  }

  walk(node, true);
  return { text, codeCount, mathCount };
}

export function normalizeSource(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}

export function hasTranslatableText(normalized) {
  if (!normalized) return false;
  const stripped = normalized
    .replace(/\[\[[CM]\d+\]\]/g, " ")
    .replace(/https?:\/\/\S+/gi, " ")
    .trim();
  if (!/[A-Za-z]{2,}/.test(stripped)) return false;

  const latinWords = stripped.match(/[A-Za-z]{2,}/g) ?? [];
  const cjkChars = stripped.match(/[\u3400-\u9fff]/g) ?? [];
  const total = latinWords.length + cjkChars.length;
  if (total === 0) return false;
  if (cjkChars.length / total > 0.4) return false;

  return true;
}

export function hashSegment(normalized) {
  return createHash("sha256").update(normalized, "utf8").digest("hex").slice(0, 12);
}

function getSegmentMeta(node) {
  const tag = node.tagName?.toLowerCase() ?? "";
  if (tag === "h2" || tag === "h3" || tag === "h4") {
    return { kind: "heading", stopAtBlocks: false };
  }
  if (tag === "p") {
    return { kind: "p", stopAtBlocks: false };
  }
  if (tag === "li") {
    const hasDirectParagraph = Array.isArray(node.children)
      && node.children.some((child) => child?.type === "element" && child.tagName?.toLowerCase() === "p");
    if (hasDirectParagraph) return null;
    return { kind: "li", stopAtBlocks: true };
  }
  if (tag === "th" || tag === "td") {
    return { kind: "cell", stopAtBlocks: true };
  }
  if (tag === "summary") {
    return { kind: "summary", stopAtBlocks: false };
  }
  if (tag === "figcaption") {
    return { kind: "figcaption", stopAtBlocks: false };
  }
  return null;
}

export function annotateAndCollectSegments(tree, collected = null) {
  function walk(node) {
    if (!node) return;
    if (node.type === "element") {
      const tag = node.tagName?.toLowerCase() ?? "";
      if (SKIP_SUBTREE_TAGS.has(tag) || isKatexNode(node)) {
        return;
      }

      const meta = getSegmentMeta(node);
      if (meta) {
        const { text, codeCount, mathCount } = extractElementText(node, {
          stopAtBlocks: meta.stopAtBlocks,
        });
        const normalized = normalizeSource(text);
        if (hasTranslatableText(normalized)) {
          const key = hashSegment(normalized);
          node.properties ??= {};
          node.properties["data-tr-key"] = key;
          node.properties["data-tr-kind"] = meta.kind;
          if (collected) {
            collected.push({
              key,
              kind: meta.kind,
              source: normalized,
              codeCount,
              mathCount,
            });
          }
        }
      }
    }

    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        walk(child);
      }
    }
  }

  walk(tree);
  return collected;
}

export function rehypeTranslationKeys() {
  return (tree) => {
    annotateAndCollectSegments(tree);
  };
}

export function routeToSlug(route) {
  return String(route ?? "")
    .replace(/^\/book\//, "")
    .replace(/\/$/, "");
}

export function translationUrlForRoute(route) {
  return `/translations/${routeToSlug(route)}.json`;
}

export function translationFilePathForRoute(projectRoot, route) {
  const slug = routeToSlug(route);
  const parts = slug.split("/").filter(Boolean);
  if (!parts.length) {
    return path.join(projectRoot, "public", "translations", "overview.json");
  }
  return `${path.join(projectRoot, "public", "translations", ...parts)}.json`;
}
