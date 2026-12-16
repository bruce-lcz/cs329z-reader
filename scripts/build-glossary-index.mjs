// Build a lightweight glossary index (term -> short definition + anchor) from
// src/content/wiki/GLOSSARY.md for the in-article term preview popover.
// Output: public/glossary-index.json (copied to dist at build time).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  extractElementText,
  hashSegment,
  normalizeSource,
  slugifyHeading,
} from "../src/lib/bilingual-segments.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const glossaryMd = path.join(projectRoot, "src/content/wiki/GLOSSARY.md");
const glossaryPayloadPath = path.join(
  projectRoot,
  "public/translations/glossary.json",
);
const outputPath = path.join(projectRoot, "public/glossary-index.json");

if (!existsSync(glossaryMd)) {
  console.warn("[glossary-index] GLOSSARY.md not found; skipping.");
  process.exit(0);
}

const payload = existsSync(glossaryPayloadPath)
  ? JSON.parse(readFileSync(glossaryPayloadPath, "utf8"))
  : null;
const segments = payload?.segments ?? {};

// --- markdown -> plain text helpers (approximating hast text extraction) ---
function mdToText(markdown) {
  return String(markdown ?? "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/(\*\*|__)([\s\S]*?)\1/g, "$2")
    .replace(/(^|\W)\*([^*]+)\*/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function mdToSegmentSource(markdown) {
  // Mirrors extractElementText: inline code/math become [[C0]] / [[M0]] ...
  let codeIndex = 0;
  let mathIndex = 0;
  const withMath = String(markdown ?? "").replace(/\$[^$]+\$/g, () => `[[M${mathIndex++}]]`);
  const withCode = withMath.replace(/`([^`]+)`/g, () => `[[C${codeIndex++}]]`);
  return normalizeSource(mdToText(withCode));
}

function zhForSource(sourceText) {
  const key = hashSegment(normalizeSource(sourceText));
  return segments[key] ?? null;
}

function stripPlaceholders(zhText, markdown) {
  // Replace [[C0]]/[[M0]] with the original inline code/math text.
  const codes = [];
  String(markdown ?? "").replace(/`([^`]+)`/g, (_m, code) => {
    codes.push(code);
    return _m;
  });
  return String(zhText)
    .replace(/\[\[\s*C\s*(\d+)\s*\]\]/gi, (_m, i) => codes[Number(i)] ?? "")
    .replace(/\[\[\s*M\s*\d+\s*\]\]/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function aliasesForTitle(title) {
  const aliases = new Set();
  const clean = title.replace(/\s+/g, " ").trim();
  if (clean) aliases.add(clean);

  const paren = clean.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  if (paren) {
    const base = paren[1].trim();
    const inner = paren[2].trim();
    if (base) aliases.add(base);
    if (inner) aliases.add(inner.replace(/^and\s+/i, ""));
    // e.g. "SWE-agent (and Mini SWE-Agent)" -> also "Mini SWE-Agent"
    const andMatch = inner.match(/^and\s+(.+)$/i);
    if (andMatch) aliases.add(andMatch[1].trim());
  }
  return [...aliases].filter((alias) => alias.length >= 2);
}

function isDistinctive(alias) {
  if (/[\u3400-\u9fff]/.test(alias)) return alias.length >= 3;
  if (alias.length < 3) return /[A-Z]{2,}/.test(alias);
  if (/[A-Z]/.test(alias.slice(1))) return true; // acronym / mixed case / proper
  if (/\s/.test(alias)) return true; // multi-word phrase
  if (alias.includes("-") && /[A-Z]/.test(alias)) return true;
  return /^[A-Z]/.test(alias); // single capitalized term (Reflexion, Compaction ...)
}

const lines = readFileSync(glossaryMd, "utf8").split(/\r?\n/);
const entries = [];
let currentGroup = "";
let current = null;
const usedSlugs = new Map();

function slugFor(title) {
  let slug = slugifyHeading(title);
  const seen = usedSlugs.get(slug) ?? 0;
  usedSlugs.set(slug, seen + 1);
  return seen === 0 ? slug : `${slug}-${seen}`;
}

for (const line of lines) {
  const h2 = line.match(/^##\s+(.+?)\s*$/);
  if (h2) {
    currentGroup = mdToText(h2[1]);
    current = null;
    continue;
  }
  const h3 = line.match(/^###\s+(.+?)\s*$/);
  if (h3) {
    const title = mdToText(h3[1]);
    current = {
      id: slugFor(title),
      title,
      group: currentGroup,
      defEn: "",
      defZh: "",
      aliases: [],
      zhAliases: [],
    };
    entries.push(current);
    continue;
  }
  if (!current) continue;

  const li = line.match(/^\s*-\s+(.+?)\s*$/);
  if (!li) continue;
  const raw = li[1];
  if (/course reference/i.test(mdToText(raw).slice(0, 24))) continue;
  if (current.defEn) continue;

  const plain = mdToText(raw);
  if (!plain) continue;
  current.defEn = plain.length > 320 ? `${plain.slice(0, 317)}...` : plain;
  const zh = zhForSource(mdToSegmentSource(raw));
  if (zh) current.defZh = stripPlaceholders(zh, raw);
}

// Resolve Chinese definitions through the exact segment extraction used by
// scripts/translate-content.mjs: render the glossary with the same Astro
// markdown processor (including KaTeX), annotate segments, then read the
// translated segment attached to the first definition element after each h3.
async function buildZhDefMap() {
  const map = new Map();
  try {
    const { createMarkdownProcessor } = await import("@astrojs/markdown-remark");
    const rehypeKatex = (await import("rehype-katex")).default;
    const rehypeRaw = (await import("rehype-raw")).default;
    const remarkGfm = (await import("remark-gfm")).default;
    const remarkMath = (await import("remark-math")).default;
    const {
      annotateAndCollectSegments,
      remarkRemoveDocumentTitle,
      remarkUnwrapCurrencyMath,
    } = await import("../src/lib/bilingual-segments.mjs");

    let capturedTree = null;
    const collectorPlugin = () => (tree) => {
      capturedTree = tree;
      annotateAndCollectSegments(tree, []);
    };
    const processor = await createMarkdownProcessor({
      remarkPlugins: [remarkGfm, remarkMath, remarkUnwrapCurrencyMath, remarkRemoveDocumentTitle],
      rehypePlugins: [rehypeRaw, rehypeKatex, collectorPlugin],
      syntaxHighlight: false,
    });
    await processor.render(readFileSync(glossaryMd, "utf8"));
    if (!capturedTree) return map;

    function elementText(node) {
      if (!node) return "";
      if (node.type === "text") return node.value ?? "";
      return (node.children ?? []).map(elementText).join("");
    }
    function collectCodes(node, out = []) {
      if (!node || node.type !== "element") return out;
      if (node.tagName === "code") {
        out.push(elementText(node));
        return out;
      }
      for (const child of node.children ?? []) collectCodes(child, out);
      return out;
    }
    function stripWithCodes(zhText, codes) {
      return String(zhText)
        .replace(/\[\[\s*C\s*(\d+)\s*\]\]/gi, (_m, i) => codes[Number(i)] ?? "")
        .replace(/\[\[\s*M\s*\d+\s*\]\]/gi, "")
        .replace(/\s+/g, " ")
        .trim();
    }

    let currentTitle = null;
    let awaitingDef = false;
    (function walk(node) {
      if (!node || node.type !== "element") {
        for (const child of node?.children ?? []) walk(child);
        return;
      }
      if (node.tagName === "h2") {
        currentTitle = null;
        awaitingDef = false;
      } else if (node.tagName === "h3") {
        currentTitle = normalizeSource(extractElementText(node).text);
        awaitingDef = true;
      } else if (awaitingDef && currentTitle) {
        const key = node.properties?.["data-tr-key"];
        const kind = node.properties?.["data-tr-kind"];
        if (key && (kind === "li" || kind === "p")) {
          const source = normalizeSource(extractElementText(node).text);
          if (!/^course reference/i.test(source)) {
            const zh = segments[key];
            if (zh) {
              const zhText = stripWithCodes(zh, collectCodes(node));
              map.set(currentTitle, zhText.length > 320 ? `${zhText.slice(0, 317)}...` : zhText);
            }
            awaitingDef = false;
          }
        }
      }
      for (const child of node.children ?? []) walk(child);
    })(capturedTree);
  } catch (error) {
    console.warn(`[glossary-index] Chinese definition lookup unavailable: ${error.message}`);
  }
  return map;
}

const zhDefMap = await buildZhDefMap();
for (const entry of entries) {
  const zhDef = zhDefMap.get(normalizeSource(entry.title));
  if (zhDef) entry.defZh = zhDef;
}

for (const entry of entries) {
  const seen = new Set();
  entry.aliases = aliasesForTitle(entry.title).filter((alias) => {
    const key = alias.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return isDistinctive(alias);
  });

  // Chinese alias from the translated heading segment, when available.
  const zhHeading = zhForSource(entry.title);
  if (zhHeading) {
    const zhTitle = stripPlaceholders(zhHeading, entry.title);
    // "MCP（模型上下文協議）" style: keep the full form and parenthesized part.
    const paren = zhTitle.match(/^(.*?)[（(]([^）)]+)[）)]\s*$/);
    const candidates = [zhTitle];
    if (paren) {
      if (paren[1].trim().length >= 2) candidates.unshift(paren[1].trim());
      if (paren[2].trim().length >= 2) candidates.push(paren[2].trim());
    }
    entry.zhAliases = [...new Set(candidates)].filter((a) => a.length >= 3);
    if (!entry.titleZh) entry.titleZh = zhTitle;
  }
  if (!entry.defZh) entry.defZh = entry.defEn;
}

const usable = entries.filter((entry) => entry.defEn && (entry.aliases.length || entry.zhAliases.length));
writeFileSync(outputPath, JSON.stringify({ version: 1, entries: usable }, null, 2));
console.log(
  `[glossary-index] wrote ${usable.length} entries (${entries.length} terms, ` +
    `${entries.filter((e) => e.defZh !== e.defEn).length} with Chinese definitions) to public/glossary-index.json`,
);
