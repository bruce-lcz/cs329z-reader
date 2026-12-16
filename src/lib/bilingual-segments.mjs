import { createHash } from "node:crypto";
import path from "node:path";
import { visit } from "unist-util-visit";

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

export function isCurrencyFalseMath(value) {
  const text = String(value ?? "");
  return /^\d[\d,]*(?:\.\d+)?[.,);:]*\s/.test(text) && !/[\\^_{}=<>]/.test(text);
}

export function remarkUnwrapCurrencyMath() {
  return (tree) => {
    visit(tree, "inlineMath", (node, index, parent) => {
      if (!parent || typeof index !== "number") return;
      if (isCurrencyFalseMath(node.value)) {
        parent.children[index] = { type: "text", value: `$${node.value}$` };
      }
    });
  };
}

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

export const SKIP_DETAILS_SUMMARIES = /^(?:how this page cites sources|mit license text)$/i;

export const NON_CONTENT_PARAGRAPH_PATTERNS = [
  /^(?:course material|reading time|course source|further course source|contributor|source type|course connections?|course link|course starting point|shorter concept guides)\s*:/i,
  /^slide (?:links|references)(?: below)? use pdf page numbers\b/i,
  /^these connections are my reading of the course (?:material|concepts)\b/i,
];

export const SIMPLE_BOILERPLATE_HEADINGS = new Set([
  "in brief",
  "the question",
  "check your understanding",
  "case and context",
  "approach and evidence",
  "lessons and trade-offs",
  "course connections",
  "limits and open questions",
  "connection to practice",
  "practice connections",
  "open questions",
  "open question",
  "evidence boundary",
  "sources",
  "references",
  "resources",
  "lecture recap",
  "related field notes",
  "run it",
  "results",
  "limits",
  "boundaries",
  "the system",
  "the setup",
  "the trade-off",
  "what i learned",
  "what i counted",
  "what changed",
  "what i would change",
  "what to carry forward",
  "questions to carry forward",
  "questions to explore",
  "overview",
  "summary",
  "next steps",
]);

export function shouldSkipSegment(kind, normalized) {
  if (!normalized) return false;
  if (kind === "heading") {
    const clean = normalized.toLowerCase().replace(/[:.?]+$/, "").trim();
    return SIMPLE_BOILERPLATE_HEADINGS.has(clean);
  }
  if (kind === "p") {
    return NON_CONTENT_PARAGRAPH_PATTERNS.some((pattern) => pattern.test(normalized));
  }
  if (kind === "summary") {
    return SKIP_DETAILS_SUMMARIES.test(normalized);
  }
  return false;
}

function shouldSkipDetailsSubtree(node) {
  if (!node || node.type !== "element" || !Array.isArray(node.children)) return false;
  const summaryNode = node.children.find(
    (child) => child?.type === "element" && child.tagName?.toLowerCase() === "summary",
  );
  if (!summaryNode) return false;
  const summaryText = normalizeSource(extractElementText(summaryNode).text);
  return SKIP_DETAILS_SUMMARIES.test(summaryText);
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
      if (tag === "details" && shouldSkipDetailsSubtree(node)) {
        return;
      }

      const meta = getSegmentMeta(node);
      if (meta) {
        const { text, codeCount, mathCount } = extractElementText(node, {
          stopAtBlocks: meta.stopAtBlocks,
        });
        const normalized = normalizeSource(text);
        if (hasTranslatableText(normalized) && !shouldSkipSegment(meta.kind, normalized)) {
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

export function slugifyHeading(text) {
  // Mirrors github-slugger (used by Astro heading ids) so generated anchors
  // match the built glossary page.
  return String(text ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\u2000-\u206F\u2E00-\u2E7F\\'!"#$%&()*+,./:;<=>?@[\]^`{|}~]/g, "")
    .replace(/\s+/g, "-");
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
