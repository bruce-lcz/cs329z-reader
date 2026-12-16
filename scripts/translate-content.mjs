import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import rehypeKatex from "rehype-katex";
import rehypeRaw from "rehype-raw";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import {
  annotateAndCollectSegments,
  remarkRemoveDocumentTitle,
  remarkUnwrapCurrencyMath,
  routeToSlug,
  translationFilePathForRoute,
} from "../src/lib/bilingual-segments.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wikiRoot = path.join(projectRoot, "src", "content", "wiki");
const sourceIndexPath = path.join(projectRoot, "src", "content", "source-index.json");
const translationsRoot = path.join(projectRoot, "public", "translations");
const manifestPath = path.join(translationsRoot, "manifest.json");
const distRoot = path.join(projectRoot, "dist");

const SYSTEM_PROMPT = `You are translating Stanford CS 329Z (Agentic Systems) course notes into natural, idiomatic Taiwan Traditional Chinese (繁體中文).

Rules:
1. Preserve ALL placeholders like [[C0]], [[C1]], [[M0]], [[M1]] EXACTLY as written — never translate, rename, reorder out of context, or drop them.
2. Keep established AI/CS technical terms, model names, benchmark names, and acronyms natural (e.g., LLM, ReAct, CoT, RAG, KV cache, MCP, Transformer, SWE-bench, pass@k, RLHF, Toolformer, Gorilla) or provide concise Chinese + English on first mention where natural.
3. Use Taiwan Traditional Chinese terminology consistently (NEVER Mainland China terms):
   - 代理人 (agent)、代理人—電腦介面 (ACI)、執行框架 (harness)、鷹架 (scaffold，禁用「腳手架」)、工作流程 (workflow，禁用「工作流」)、控制流程 (control flow，禁用「控制流」)
   - 上下文 (context)、提示詞 (prompt)、微調 (fine-tuning)、檢索增強生成 (RAG)、工具呼叫 (tool call)、推論 (inference)、評測 (evaluation)
   - 迴圈 (loop / 迴歸 regression，禁用「回歸測試／自回歸」)、取樣 (sampling，禁用「採樣」)、正式環境 (production，禁用「生產環境」)、本機 (local machine，禁用「本地」；若指 scoped/regional 則譯「局部」)
   - 工作階段 (session，禁用「會話」)、封存 (archival，禁用「歸檔」)、預設 (default，禁用「默認」)、金鑰／機密資訊 (key/secret，禁用「密鑰」)、門檻值 (threshold，禁用「閾值」)
   - 協定 (protocol，禁用「協議」)、主控台 (console，禁用「控制台」)、沙盒 (sandbox，禁用「沙箱」)、管線 (pipeline，禁用「流水線」)、斷詞器 (tokenizer，禁用「分詞器」)
   - 正規化 (normalize，禁用「歸一化」)、活化 (activation，禁用「激活」)、集束搜尋 (beam search，禁用「束搜尋」)、預填 (prefill，禁用「預填充」)、端對端 (end-to-end，禁用「端到端」)
   - 去除重複 (dedup，禁用「去重」)、寫死 (hardcode，禁用「硬編碼」)、正規表示式 (regex，禁用「正規表達式」)、測試樣本 (test fixture，禁用「測試固件／夾具」)
   - 持久執行 (durable execution，禁用「永續執行」)、標準解答 (answer key，禁用「解答金鑰」)、回答依據 (grounding，禁用「接地／落地」)、工程蜂群 (engineering swarm)、變異檢查 (mutation check，禁用「突變檢查」)
   - 實務筆記 (field notes)、課程影片 / 課程錄影 (lecture video / recording)、第 N 講 (Lecture N)、重點整理 (What to carry forward)
   - 用字依台灣教育部標準（分布、發布、摻雜），使用全形標點符號與全形括號（）.
4. Return ONLY valid JSON matching the requested schema.`;

function parseArgs(argv) {
  const args = {
    status: false,
    verify: false,
    dist: false,
    exportDir: null,
    importDir: null,
    provider: null,
    model: null,
    baseUrl: null,
    only: [],
    category: null,
    mainLectures: false,
    concurrency: 3,
    batchSize: 12,
    dryRun: false,
    force: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--status") args.status = true;
    else if (token === "--verify") args.verify = true;
    else if (token === "--dist") args.dist = true;
    else if (token === "--main-lectures") args.mainLectures = true;
    else if (token === "--dry-run") args.dryRun = true;
    else if (token === "--force") args.force = true;
    else if (token === "-h" || token === "--help") args.help = true;
    else if (token === "--export") args.exportDir = argv[++i] ?? null;
    else if (token === "--import") args.importDir = argv[++i] ?? null;
    else if (token === "--provider") args.provider = argv[++i] ?? null;
    else if (token === "--model") args.model = argv[++i] ?? null;
    else if (token === "--base-url") args.baseUrl = argv[++i] ?? null;
    else if (token === "--category") args.category = argv[++i] ?? null;
    else if (token === "--only") {
      const val = argv[++i] ?? "";
      args.only.push(...val.split(",").map((s) => s.trim()).filter(Boolean));
    } else if (token === "--concurrency") {
      args.concurrency = Math.max(1, Number.parseInt(argv[++i] ?? "3", 10) || 3);
    } else if (token === "--batch-size") {
      args.batchSize = Math.max(1, Number.parseInt(argv[++i] ?? "12", 10) || 12);
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }
  return args;
}

function printHelp() {
  console.log(`Usage: node scripts/translate-content.mjs [options]

Modes:
  --status                  Show translation coverage and rebuild manifest.json
  --verify [--dist]         Verify existing translations (placeholders, JSON, and optional dist HTML parity)
  --export <dir>            Export deduplicated source segments for offline translation
  --import <dir>            Import and validate translated JSON files from <dir>
  (default)                 Translate missing segments via Gemini, OpenAI, or Ollama

Selection filters:
  --only <id1,id2>          Comma-separated document IDs, filenames, or slugs
  --category <name>         lectures | concepts | field-notes | examples | reference
  --main-lectures           Only the 17 main lecture documents

Provider options:
  --provider <name>         gemini | openai | ollama (auto-detected from env if omitted)
  --model <name>            Model ID (defaults: gemini-2.5-flash, gpt-4o-mini, qwen2.5:14b)
  --base-url <url>          Custom API endpoint base URL
  --concurrency <n>         Parallel document workers (default: 3)
  --batch-size <n>          Segments per request (default: 12)
  --force                   Re-translate segments already present in output JSON
  --dry-run                 Preview target documents and segment counts without calling API`);
}

async function createExtractor() {
  let currentCollector = [];
  const collectorPlugin = () => (tree) => {
    annotateAndCollectSegments(tree, currentCollector);
  };
  const processor = await createMarkdownProcessor({
    remarkPlugins: [remarkGfm, remarkMath, remarkUnwrapCurrencyMath, remarkRemoveDocumentTitle],
    rehypePlugins: [rehypeRaw, rehypeKatex, collectorPlugin],
    syntaxHighlight: false,
  });

  return async function extractSegmentsForFile(id) {
    const filePath = path.join(wikiRoot, ...id.split("/"));
    const markdown = await readFile(filePath, "utf8");
    currentCollector = [];
    await processor.render(markdown);
    const deduped = [];
    const seen = new Set();
    for (const seg of currentCollector) {
      if (seen.has(seg.key)) continue;
      seen.add(seg.key);
      deduped.push(seg);
    }
    return deduped;
  };
}

function selectDocuments(sourceIndex, args) {
  const docs = sourceIndex.documents.filter((doc) => doc.id !== "README.zh-TW.md");
  const mainLectureIds = new Set(
    (sourceIndex.navigation?.lectures ?? [])
      .map((group) => group.items?.[0]?.id)
      .filter(Boolean),
  );

  return docs.filter((doc) => {
    if (args.mainLectures && !mainLectureIds.has(doc.id)) return false;
    if (args.category) {
      const cat = doc.category === "lectures" || doc.category === "concepts" || doc.category === "field-notes" || doc.category === "examples"
        ? doc.category
        : "reference";
      if (cat !== args.category) return false;
    }
    if (args.only.length > 0) {
      const slug = routeToSlug(doc.route);
      const base = path.posix.basename(doc.id);
      const match = args.only.some((needle) => {
        const clean = needle.replace(/^\/book\//, "").replace(/\/$/, "");
        return doc.id === needle || doc.id.endsWith(`/${needle}`) || base === needle || slug === clean;
      });
      if (!match) return false;
    }
    return true;
  });
}

async function writeJsonAtomic(filePath, data) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tempPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  await rename(tempPath, filePath);
}

async function readExistingTranslation(route) {
  const filePath = translationFilePathForRoute(projectRoot, route);
  if (!existsSync(filePath)) return null;
  const raw = await readFile(filePath, "utf8");
  return JSON.parse(raw);
}

function extractPlaceholders(text) {
  const matches = String(text ?? "").match(/\[\s*\[\s*[CM]\s*\d+\s*\]\s*\]/gi) ?? [];
  return matches.map((token) => token.replace(/\s+/g, "").toUpperCase());
}

function placeholdersMatch(source, translated) {
  const expected = extractPlaceholders(source);
  const actual = extractPlaceholders(translated);
  if (expected.length !== actual.length) return false;
  const expectedCounts = new Map();
  const actualCounts = new Map();
  for (const token of expected) expectedCounts.set(token, (expectedCounts.get(token) ?? 0) + 1);
  for (const token of actual) actualCounts.set(token, (actualCounts.get(token) ?? 0) + 1);
  if (expectedCounts.size !== actualCounts.size) return false;
  for (const [token, count] of expectedCounts) {
    if (actualCounts.get(token) !== count) return false;
  }
  return true;
}

async function rebuildManifest(sourceIndex, extractSegments) {
  const entries = [];
  for (const doc of sourceIndex.documents) {
    if (doc.id === "README.zh-TW.md") continue;
    const filePath = translationFilePathForRoute(projectRoot, doc.route);
    if (!existsSync(filePath)) continue;
    try {
      const payload = JSON.parse(await readFile(filePath, "utf8"));
      const segments = await extractSegments(doc.id);
      const translatedCount = segments.filter((s) => Boolean(payload.segments?.[s.key]?.trim())).length;
      entries.push({
        id: doc.id,
        route: doc.route,
        titleEn: doc.title,
        titleZh: payload.titleZh ?? "",
        translatedSegments: translatedCount,
        totalSegments: segments.length,
        complete: translatedCount === segments.length,
      });
    } catch {
      // Skip malformed files here; --verify catches them explicitly.
    }
  }

  const manifest = {
    version: 1,
    sourceCommit: sourceIndex.commit,
    generatedAt: new Date().toISOString(),
    translatedCount: entries.length,
    totalDocuments: sourceIndex.documents.filter((d) => d.id !== "README.zh-TW.md").length,
    documents: entries.sort((a, b) => a.id.localeCompare(b.id)),
  };
  await writeJsonAtomic(manifestPath, manifest);
  return manifest;
}

async function runStatus(sourceIndex, extractSegments) {
  const manifest = await rebuildManifest(sourceIndex, extractSegments);
  const byCategory = new Map();
  const docMap = new Map(sourceIndex.documents.map((d) => [d.id, d]));
  const translatedMap = new Map(manifest.documents.map((d) => [d.id, d]));

  for (const doc of sourceIndex.documents) {
    if (doc.id === "README.zh-TW.md") continue;
    const cat = ["lectures", "concepts", "field-notes", "examples"].includes(doc.category)
      ? doc.category
      : "reference";
    const stat = byCategory.get(cat) ?? { total: 0, translated: 0, complete: 0 };
    stat.total += 1;
    const tr = translatedMap.get(doc.id);
    if (tr) {
      stat.translated += 1;
      if (tr.complete) stat.complete += 1;
    }
    byCategory.set(cat, stat);
  }

  console.log(`Source commit: ${sourceIndex.commit}`);
  console.log(`Translated documents: ${manifest.translatedCount}/${manifest.totalDocuments}`);
  for (const [cat, stat] of byCategory) {
    console.log(`  ${cat.padEnd(14)} ${stat.translated}/${stat.total} (${stat.complete} complete)`);
  }
  if (manifest.documents.length) {
    console.log("\nTranslated pages:");
    for (const item of manifest.documents) {
      const mark = item.complete ? "OK" : "PARTIAL";
      console.log(`  [${mark}] ${item.id} (${item.translatedSegments}/${item.totalSegments})`);
    }
  }
  void docMap;
}

async function walkJsonFiles(dir) {
  const results = [];
  if (!existsSync(dir)) return results;
  async function walk(current) {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(fullPath);
      else if (entry.isFile() && entry.name.endsWith(".json")) results.push(fullPath);
    }
  }
  await walk(dir);
  return results;
}

async function runVerify(sourceIndex, extractSegments, checkDist) {
  const docByRoute = new Map(
    sourceIndex.documents.map((doc) => [doc.route, doc]),
  );
  const files = (await walkJsonFiles(translationsRoot)).filter(
    (file) => path.resolve(file) !== path.resolve(manifestPath),
  );

  let errorCount = 0;
  let checkedCount = 0;

  for (const filePath of files) {
    const rel = path.relative(translationsRoot, filePath).replaceAll("\\", "/");
    const slug = rel.replace(/\.json$/i, "");
    const route = `/book/${slug}/`;
    const doc = docByRoute.get(route);
    if (!doc) {
      console.error(`[FAIL] ${rel}: no matching document for route ${route}`);
      errorCount += 1;
      continue;
    }

    let payload;
    try {
      payload = JSON.parse(await readFile(filePath, "utf8"));
    } catch (err) {
      console.error(`[FAIL] ${rel}: invalid JSON (${err.message})`);
      errorCount += 1;
      continue;
    }

    if (!payload.titleZh || !String(payload.titleZh).trim()) {
      console.error(`[FAIL] ${rel}: missing titleZh`);
      errorCount += 1;
    }

    const segments = await extractSegments(doc.id);
    const segObj = payload.segments ?? {};
    let translatedCount = 0;
    let placeholderErrors = 0;
    let documentErrors = payload.titleZh && String(payload.titleZh).trim() ? 0 : 1;

    for (const seg of segments) {
      const zh = segObj[seg.key];
      if (!zh || !String(zh).trim()) continue;
      translatedCount += 1;
      if (!placeholdersMatch(seg.source, zh)) {
        placeholderErrors += 1;
        console.error(
          `[FAIL] ${rel} key=${seg.key}: placeholder mismatch.\n  expected: ${extractPlaceholders(seg.source).join(", ")}\n  actual:   ${extractPlaceholders(zh).join(", ")}`,
        );
      }
    }

    if (placeholderErrors > 0) {
      errorCount += placeholderErrors;
      documentErrors += placeholderErrors;
    }

    if (checkDist) {
      const distHtmlPath = path.join(distRoot, "book", ...slug.split("/"), "index.html");
      if (!existsSync(distHtmlPath)) {
        console.error(`[FAIL] ${rel}: built HTML not found at ${distHtmlPath}`);
        errorCount += 1;
        documentErrors += 1;
      } else {
        const html = await readFile(distHtmlPath, "utf8");
        const htmlKeys = Array.from(html.matchAll(/data-tr-key="([a-f0-9]+)"/g), (m) => m[1]);
        const htmlKeySet = new Set(htmlKeys);
        const sourceKeySet = new Set(segments.map((segment) => segment.key));
        const missingFromHtml = [...sourceKeySet].filter((key) => !htmlKeySet.has(key));
        const unexpectedInHtml = [...htmlKeySet].filter((key) => !sourceKeySet.has(key));
        const missingFromJson = [...htmlKeySet].filter((key) => !segObj[key] || !String(segObj[key]).trim());

        if (missingFromHtml.length > 0 || unexpectedInHtml.length > 0) {
          console.error(
            `[FAIL] ${rel}: dist HTML segment keys differ from the source (${missingFromHtml.length} missing, ${unexpectedInHtml.length} unexpected).`,
          );
          errorCount += 1;
          documentErrors += 1;
        }
        if (missingFromJson.length > 0) {
          console.error(
            `[FAIL] ${rel}: ${missingFromJson.length} HTML data-tr-key(s) missing in translation JSON (first: ${missingFromJson.slice(0, 5).join(", ")})`,
          );
          errorCount += 1;
          documentErrors += 1;
        }
      }
    }

    checkedCount += 1;
    console.log(
      `${documentErrors === 0 ? "[PASS]" : "[FAIL]"} ${rel}: ${translatedCount}/${segments.length} segments, ${placeholderErrors} placeholder errors${checkDist && documentErrors === 0 ? ", dist HTML keys match source" : ""}`,
    );
  }

  console.log(`\nVerified ${checkedCount} translation file(s), ${errorCount} error(s).`);
  if (errorCount > 0) process.exitCode = 1;
}

async function runExport(sourceIndex, extractSegments, args) {
  const docs = selectDocuments(sourceIndex, args);
  const outRoot = path.resolve(projectRoot, args.exportDir);
  await mkdir(outRoot, { recursive: true });

  for (const doc of docs) {
    const slug = routeToSlug(doc.route);
    const segments = await extractSegments(doc.id);
    const outPath = path.join(outRoot, ...slug.split("/")) + ".source.json";
    await writeJsonAtomic(outPath, {
      version: 1,
      id: doc.id,
      route: doc.route,
      sourceCommit: sourceIndex.commit,
      titleEn: doc.title,
      segmentCount: segments.length,
      segments,
    });
    console.log(`Exported ${doc.id} (${segments.length} segments) -> ${path.relative(projectRoot, outPath)}`);
  }
}

async function runImport(sourceIndex, extractSegments, args) {
  const importRoot = path.resolve(projectRoot, args.importDir);
  const files = await walkJsonFiles(importRoot);
  if (!files.length) {
    throw new Error(`No JSON files found in ${importRoot}`);
  }

  const docById = new Map(sourceIndex.documents.map((d) => [d.id, d]));
  const docByRoute = new Map(sourceIndex.documents.map((d) => [d.route, d]));
  let imported = 0;

  for (const filePath of files) {
    const incoming = JSON.parse(await readFile(filePath, "utf8"));
    const doc = (incoming.id && docById.get(incoming.id)) || (incoming.route && docByRoute.get(incoming.route));
    if (!doc) {
      console.warn(`[SKIP] ${filePath}: unknown document id/route.`);
      continue;
    }
    const sourceSegments = await extractSegments(doc.id);
    const sourceByKey = new Map(sourceSegments.map((s) => [s.key, s]));
    const existing = (await readExistingTranslation(doc.route)) ?? {
      version: 1,
      id: doc.id,
      route: doc.route,
      sourceCommit: sourceIndex.commit,
      lang: "zh-Hant",
      titleEn: doc.title,
      titleZh: "",
      segments: {},
    };

    if (incoming.titleZh && String(incoming.titleZh).trim()) {
      existing.titleZh = String(incoming.titleZh).trim();
    }

    const incomingSegs = incoming.segments ?? {};
    let accepted = 0;
    for (const [key, zhValue] of Object.entries(incomingSegs)) {
      const src = sourceByKey.get(key);
      if (!src || typeof zhValue !== "string" || !zhValue.trim()) continue;
      if (!placeholdersMatch(src.source, zhValue)) {
        throw new Error(`Placeholder mismatch in ${doc.id} key=${key}`);
      }
      existing.segments[key] = zhValue.trim();
      accepted += 1;
    }
    existing.sourceCommit = sourceIndex.commit;
    existing.titleEn = doc.title;

    const targetPath = translationFilePathForRoute(projectRoot, doc.route);
    await writeJsonAtomic(targetPath, existing);
    imported += 1;
    console.log(`Imported ${doc.id}: ${accepted} valid segment(s) -> ${path.relative(projectRoot, targetPath)}`);
  }

  await rebuildManifest(sourceIndex, extractSegments);
  console.log(`Imported ${imported} file(s) and updated manifest.json.`);
}

function resolveProvider(args) {
  let provider = args.provider?.toLowerCase() ?? null;
  if (!provider) {
    if (process.env.GEMINI_API_KEY) provider = "gemini";
    else if (process.env.OPENAI_API_KEY) provider = "openai";
    else if (process.env.OLLAMA_HOST) provider = "ollama";
  }
  if (!provider || !["gemini", "openai", "ollama"].includes(provider)) {
    throw new Error(
      "No translation provider configured. Set GEMINI_API_KEY, OPENAI_API_KEY, or OLLAMA_HOST, or pass --provider gemini|openai|ollama.",
    );
  }
  const model = args.model ?? (
    provider === "gemini"
      ? "gemini-2.5-flash"
      : provider === "openai"
        ? "gpt-4o-mini"
        : "qwen2.5:14b"
  );
  return { provider, model, baseUrl: args.baseUrl };
}

async function fetchWithRetry(url, init, attempt = 1) {
  const response = await fetch(url, init);
  if (response.ok) return response;
  if ((response.status === 429 || response.status >= 500) && attempt < 5) {
    const delayMs = 1000 * 2 ** (attempt - 1) + Math.floor(Math.random() * 400);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return fetchWithRetry(url, init, attempt + 1);
  }
  const errBody = await response.text().catch(() => "");
  throw new Error(`HTTP ${response.status}: ${errBody.slice(0, 300)}`);
}

async function callTranslator(cfg, userPayload) {
  const promptText = `Translate the title (if provided) and each segment from English into Traditional Chinese (zh-Hant).
Return JSON: { "titleZh"?: string, "segments": { "<key>": "<translated>" } }.

Input:
${JSON.stringify(userPayload, null, 2)}`;

  if (cfg.provider === "gemini") {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY is required for --provider gemini.");
    const base = (cfg.baseUrl ?? "https://generativelanguage.googleapis.com").replace(/\/$/, "");
    const url = `${base}/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetchWithRetry(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: promptText }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.2,
        },
      }),
    });
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
    return JSON.parse(text);
  }

  if (cfg.provider === "openai") {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new Error("OPENAI_API_KEY is required for --provider openai.");
    const base = (cfg.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "");
    const res = await fetchWithRetry(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: promptText },
        ],
      }),
    });
    const data = await res.json();
    const text = data.choices?.[0]?.message?.content ?? "{}";
    return JSON.parse(text);
  }

  // Ollama
  const base = (cfg.baseUrl ?? process.env.OLLAMA_HOST ?? "http://127.0.0.1:11434").replace(/\/$/, "");
  const res = await fetchWithRetry(`${base}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: cfg.model,
      stream: false,
      format: "json",
      options: { temperature: 0.2 },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: promptText },
      ],
    }),
  });
  const data = await res.json();
  return JSON.parse(data.message?.content ?? "{}");
}

async function translateDocument(doc, sourceIndex, extractSegments, cfg, args) {
  const segments = await extractSegments(doc.id);
  const existing = (await readExistingTranslation(doc.route)) ?? {
    version: 1,
    id: doc.id,
    route: doc.route,
    sourceCommit: sourceIndex.commit,
    lang: "zh-Hant",
    titleEn: doc.title,
    titleZh: "",
    segments: {},
  };

  const pending = args.force
    ? segments
    : segments.filter((seg) => !existing.segments?.[seg.key]?.trim());
  const needsTitle = args.force || !existing.titleZh?.trim();

  if (pending.length === 0 && !needsTitle) {
    console.log(`[SKIP] ${doc.id}: already complete (${segments.length} segments).`);
    return;
  }

  if (args.dryRun) {
    console.log(`[DRY-RUN] ${doc.id}: ${pending.length}/${segments.length} segments pending (title needed: ${needsTitle}).`);
    return;
  }

  const outPath = translationFilePathForRoute(projectRoot, doc.route);
  for (let i = 0; i < Math.max(1, pending.length); i += args.batchSize) {
    const batch = pending.slice(i, i + args.batchSize);
    const requestPayload = {
      ...(i === 0 && needsTitle ? { titleEn: doc.title } : {}),
      segments: Object.fromEntries(batch.map((s) => [s.key, s.source])),
    };

    const result = await callTranslator(cfg, requestPayload);
    if (i === 0 && needsTitle && typeof result.titleZh === "string" && result.titleZh.trim()) {
      existing.titleZh = result.titleZh.trim();
    }

    const failed = [];
    for (const seg of batch) {
      const zh = result.segments?.[seg.key];
      if (typeof zh === "string" && zh.trim() && placeholdersMatch(seg.source, zh)) {
        existing.segments[seg.key] = zh.trim();
      } else {
        failed.push(seg);
      }
    }

    for (const seg of failed) {
      const retry = await callTranslator(cfg, { segments: { [seg.key]: seg.source } });
      const zh = retry.segments?.[seg.key];
      if (typeof zh === "string" && zh.trim() && placeholdersMatch(seg.source, zh)) {
        existing.segments[seg.key] = zh.trim();
      } else {
        console.warn(`[WARN] ${doc.id} key=${seg.key}: retry failed placeholder check, skipping.`);
      }
    }

    existing.sourceCommit = sourceIndex.commit;
    existing.titleEn = doc.title;
    await writeJsonAtomic(outPath, existing);
    if (pending.length === 0) break;
  }

  console.log(`[DONE] ${doc.id}: ${Object.keys(existing.segments).length}/${segments.length} segments saved.`);
}

async function runBatchTranslate(sourceIndex, extractSegments, args) {
  const docs = selectDocuments(sourceIndex, args);
  if (!docs.length) {
    console.log("No matching documents.");
    return;
  }

  const cfg = args.dryRun ? null : resolveProvider(args);
  let cursor = 0;

  async function worker() {
    while (cursor < docs.length) {
      const doc = docs[cursor++];
      await translateDocument(doc, sourceIndex, extractSegments, cfg, args);
    }
  }

  const workers = Array.from({ length: Math.min(args.concurrency, docs.length) }, () => worker());
  await Promise.all(workers);

  if (!args.dryRun) {
    await rebuildManifest(sourceIndex, extractSegments);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const sourceIndex = JSON.parse(await readFile(sourceIndexPath, "utf8"));
  const extractSegments = await createExtractor();

  if (args.status) {
    await runStatus(sourceIndex, extractSegments);
  } else if (args.verify) {
    await runVerify(sourceIndex, extractSegments, args.dist);
  } else if (args.exportDir) {
    await runExport(sourceIndex, extractSegments, args);
  } else if (args.importDir) {
    await runImport(sourceIndex, extractSegments, args);
  } else {
    await runBatchTranslate(sourceIndex, extractSegments, args);
  }
}

main().catch((error) => {
  console.error(error?.stack || error?.message || String(error));
  process.exitCode = 1;
});
