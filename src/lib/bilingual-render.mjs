import { existsSync, readFileSync } from "node:fs";
import {
  SKIP_SUBTREE_TAGS,
  BLOCK_STOP_TAGS,
  extractElementText,
  hashSegment,
  hasTranslatableText,
  isKatexNode,
  normalizeSource,
  translationFilePathForRoute,
} from "./bilingual-segments.mjs";

const LIST_BLOCK_TAGS = new Set(["ul", "ol", "pre", "table", "blockquote", "details", "figure"]);
const PLACEHOLDER_PATTERN = /\[\s*\[\s*([CM])\s*(\d+)\s*\]\s*\]/gi;

function cloneNode(node) {
  return JSON.parse(JSON.stringify(node));
}

function classNames(node) {
  const value = node?.properties?.className;
  if (Array.isArray(value)) return value;
  if (typeof value === "string") return value.split(/\s+/).filter(Boolean);
  return [];
}

function addClass(node, ...names) {
  node.properties ??= {};
  const current = classNames(node);
  for (const name of names) {
    if (!current.includes(name)) current.push(name);
  }
  node.properties.className = current;
}

function elementNode(tagName, classes, children) {
  return {
    type: "element",
    tagName,
    properties: { className: classes, lang: "zh-Hant" },
    children,
  };
}

function collectPlaceholders(root, stopAtBlocks) {
  const codes = [];
  const maths = [];

  function walk(node, isRoot) {
    if (!node || node.type !== "element") return;
    if (!isRoot) {
      if (classNames(node).includes("bilingual-zh")) return;
      const tag = node.tagName?.toLowerCase() ?? "";
      if (tag === "br" || tag === "img") return;
      if (isKatexNode(node)) {
        maths.push(node);
        return;
      }
      if (tag === "code") {
        codes.push(node);
        return;
      }
      if (SKIP_SUBTREE_TAGS.has(tag)) return;
      if (stopAtBlocks && BLOCK_STOP_TAGS.has(tag)) return;
    }
    for (const child of node.children ?? []) walk(child, false);
  }

  walk(root, true);
  return { codes, maths };
}

function buildZhChildren(sourceNode, zhText, stopAtBlocks) {
  const { codes, maths } = collectPlaceholders(sourceNode, stopAtBlocks);
  const children = [];
  let lastIndex = 0;

  for (const match of zhText.matchAll(PLACEHOLDER_PATTERN)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      children.push({ type: "text", value: zhText.slice(lastIndex, start) });
    }
    const kind = match[1].toUpperCase();
    const index = Number.parseInt(match[2], 10);
    const target = kind === "C" ? codes[index] : maths[index];
    if (target) children.push(cloneNode(target));
    lastIndex = start + match[0].length;
  }

  if (lastIndex < zhText.length) {
    children.push({ type: "text", value: zhText.slice(lastIndex) });
  }
  return children;
}

// Wrap the leading inline (non-block) children of a li/cell/summary in a span so
// pure-Chinese mode can hide the English inline run while keeping nested
// blocks (lists, code, tables) visible.
function wrapOriginalInline(node, { wrapAll = false } = {}) {
  const children = node.children ?? [];
  if (!children.length) return;

  let split = children.length;
  if (!wrapAll) {
    const blockIndex = children.findIndex(
      (child) => child.type === "element" && LIST_BLOCK_TAGS.has(child.tagName?.toLowerCase() ?? ""),
    );
    if (blockIndex !== -1) split = blockIndex;
  }
  if (split === 0) return;

  const prefix = children.slice(0, split);
  const hasClass = prefix.some((child) => child.type === "element" && classNames(child).includes("original-en"));
  if (hasClass) return;

  const span = {
    type: "element",
    tagName: "span",
    properties: { className: ["original-en"] },
    children: prefix,
  };
  node.children = [span, ...children.slice(split)];
}

function injectFor(node, parent, index, segments) {
  const key = node.properties?.["data-tr-key"];
  const kind = node.properties?.["data-tr-kind"] ?? "p";
  if (!key || node.properties?.["data-tr-injected"] === "true" || !parent) return;

  const zhText = segments?.[key];
  if (!zhText || !String(zhText).trim()) return;
  const stripped = String(zhText).replace(/\[\[\s*[CM]\s*\d+\s*\]\]/gi, "");
  if (!/[\u3400-\u9fff]/.test(stripped)) return;

  const tag = node.tagName?.toLowerCase() ?? "";
  const stopAtBlocks = kind === "li" || kind === "cell";
  const zhChildren = buildZhChildren(node, zhText, stopAtBlocks);

  node.properties["data-tr-injected"] = "true";
  addClass(node, "has-bilingual-zh");

  if (kind === "heading") {
    parent.children.splice(
      index + 1,
      0,
      elementNode("p", ["bilingual-zh", "bilingual-zh-heading", `bilingual-zh-${tag}`], zhChildren),
    );
    return;
  }

  if (kind === "p") {
    parent.children.splice(index + 1, 0, elementNode("p", ["bilingual-zh", "bilingual-zh-p"], zhChildren));
    return;
  }

  if (kind === "figcaption") {
    parent.children.splice(
      index + 1,
      0,
      elementNode("p", ["bilingual-zh", "bilingual-zh-figcaption"], zhChildren),
    );
    return;
  }

  if (kind === "li") {
    wrapOriginalInline(node);
    const zhNode = elementNode("div", ["bilingual-zh", "bilingual-zh-li"], zhChildren);
    const firstBlock = node.children.findIndex(
      (child) => child.type === "element" && LIST_BLOCK_TAGS.has(child.tagName?.toLowerCase() ?? ""),
    );
    if (firstBlock === -1) node.children.push(zhNode);
    else node.children.splice(firstBlock, 0, zhNode);
    return;
  }

  if (kind === "cell") {
    wrapOriginalInline(node, { wrapAll: true });
    node.children.push(elementNode("div", ["bilingual-zh", "bilingual-zh-cell"], zhChildren));
    return;
  }

  if (kind === "summary") {
    wrapOriginalInline(node, { wrapAll: true });
    node.children.push(elementNode("span", ["bilingual-zh", "bilingual-zh-summary"], zhChildren));
  }
}

// Boilerplate paragraphs (course material links, reading time, contributor
// lines) are intentionally not annotated as segments, so they never received
// translations. When a translation for one already exists in the payload,
// inject it as a "meta" segment: the English original stays visible in every
// mode because it carries the actual links.
function injectMetaParagraph(node, parent, index, zhText) {
  const zhChildren = buildZhChildren(node, zhText, false);
  node.properties ??= {};
  node.properties["data-tr-kind"] = "meta";
  node.properties["data-tr-injected"] = "true";
  addClass(node, "has-bilingual-zh", "meta-original");
  parent.children.splice(index + 1, 0, elementNode("p", ["bilingual-zh", "bilingual-zh-p"], zhChildren));
}

function tryInjectMeta(node, parent, index, segments) {
  if ((node.tagName ?? "").toLowerCase() !== "p") return;
  if (node.properties?.["data-tr-key"]) return;
  if (classNames(node).includes("bilingual-zh")) return;
  const normalized = normalizeSource(extractElementText(node).text);
  if (!hasTranslatableText(normalized)) return;
  const zhText = segments?.[hashSegment(normalized)];
  if (!zhText || !String(zhText).trim()) return;
  if (!/[\u3400-\u9fff]/.test(String(zhText).replace(/\[\[\s*[CM]\s*\d+\s*\]\]/gi, ""))) return;
  injectMetaParagraph(node, parent, index, String(zhText));
}

function processChildren(parent, segments) {
  if (!parent || !Array.isArray(parent.children)) return;
  for (let i = 0; i < parent.children.length; i += 1) {
    const child = parent.children[i];
    if (!child || child.type !== "element") continue;
    injectFor(child, parent, i, segments);
    if (!child.properties?.["data-tr-key"]) tryInjectMeta(child, parent, i, segments);
    processChildren(child, segments);
  }
}

export function rehypeInjectTranslations({ projectRoot, routesBySourceId }) {
  const payloadCache = new Map();

  function loadPayload(route) {
    if (!route) return null;
    if (payloadCache.has(route)) return payloadCache.get(route);
    let payload = null;
    try {
      const filePath = translationFilePathForRoute(projectRoot, route);
      if (existsSync(filePath)) {
        payload = JSON.parse(readFileSync(filePath, "utf8"));
      }
    } catch {
      payload = null;
    }
    payloadCache.set(route, payload);
    return payload;
  }

  return (tree, file) => {
    const filePath = (file?.history?.at(-1) ?? file?.path ?? "").replaceAll("\\", "/");
    const sourceId = filePath
      .replace(/^.*?src\/content\/wiki\//, "")
      .replace(/\.mdx?$/i, "")
      .toLowerCase();
    const route = routesBySourceId?.get(sourceId);
    const payload = loadPayload(route);
    if (!payload?.segments) return;
    processChildren(tree, payload.segments);
  };
}
