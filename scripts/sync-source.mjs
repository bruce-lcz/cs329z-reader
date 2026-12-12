import { execFileSync } from "node:child_process";
import { existsSync as pathExistsSync } from "node:fs";
import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { assetRights } from "../src/lib/asset-rights.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lockPath = path.join(projectRoot, "content", "source-lock.json");
const generatedContent = path.join(projectRoot, "src", "content", "wiki");
const assetTarget = path.join(projectRoot, "public", "upstream");
const repositoryUrl = "https://github.com/bohr109/cs329z-learning-notes.git";

await mkdir(path.dirname(lockPath), { recursive: true });
let lock;
try {
  lock = JSON.parse(await readFile(lockPath, "utf8"));
} catch {
  lock = { repository: "bohr109/cs329z-learning-notes", commit: null };
}

const shouldUpdate = process.argv.includes("--latest");
const commit = shouldUpdate
  ? execFileSync("git", ["ls-remote", repositoryUrl, "refs/heads/main"], { encoding: "utf8" }).trim().split(/\s+/)[0]
  : lock.commit;

if (!commit || !/^[0-9a-f]{40}$/i.test(commit)) {
  throw new Error("No valid source commit is pinned. Run with --latest to choose the current upstream version.");
}

const checkoutPath = path.join(tmpdir(), `cs329z-source-${process.pid}`);
const runId = `${process.pid}-${Date.now()}`;
const contentStage = `${generatedContent}.staging-${runId}`;
const assetStage = path.join(projectRoot, "content", "source-staging", `upstream-${runId}`);
const sourceIndexPath = path.join(projectRoot, "src", "content", "source-index.json");
const sourceVersionPath = path.join(projectRoot, "content", "source-version.json");
const sourceIndexStage = `${sourceIndexPath}.staging-${runId}`;
const sourceVersionStage = `${sourceVersionPath}.staging-${runId}`;
const lockStage = `${lockPath}.staging-${runId}`;
const targets = [
  { target: generatedContent, staged: contentStage, backup: `${generatedContent}.previous-${runId}` },
  { target: assetTarget, staged: assetStage, backup: `${assetTarget}.previous-${runId}` },
  { target: sourceIndexPath, staged: sourceIndexStage, backup: `${sourceIndexPath}.previous-${runId}` },
  { target: sourceVersionPath, staged: sourceVersionStage, backup: `${sourceVersionPath}.previous-${runId}` },
  { target: lockPath, staged: lockStage, backup: `${lockPath}.previous-${runId}` },
];

await rm(checkoutPath, { recursive: true, force: true });

try {
  execFileSync("git", ["clone", "--filter=blob:none", "--no-checkout", repositoryUrl, checkoutPath], { stdio: "inherit" });
  execFileSync("git", ["-C", checkoutPath, "fetch", "--depth=1", "origin", commit], { stdio: "inherit" });
  execFileSync("git", ["-C", checkoutPath, "checkout", "--detach", commit], { stdio: "inherit" });

  const sourceIndex = await readFile(path.join(checkoutPath, "INDEX.md"), "utf8");
  const documents = [];
  const markdownById = new Map();
  const sourceFiles = [];
  const sourceDirectories = [];
  await mkdir(contentStage, { recursive: true });
  await mkdir(assetStage, { recursive: true });

  async function walk(relativeDirectory = "") {
    const absoluteDirectory = path.join(checkoutPath, relativeDirectory);
    const entries = await readdir(absoluteDirectory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".") || ["node_modules", "local-notes"].includes(entry.name)) continue;
      const relativePath = path.posix.join(relativeDirectory.replaceAll("\\", "/"), entry.name);
      const absolutePath = path.join(checkoutPath, relativePath);
      if (entry.isDirectory()) {
        sourceDirectories.push(relativePath);
        await walk(relativePath);
        continue;
      }
      if (!entry.isFile()) continue;

      sourceFiles.push(relativePath);
      const lowerPath = relativePath.toLowerCase();
      if (/\.md$/.test(lowerPath)) {
        const text = await readFile(absolutePath, "utf8");
        const destination = path.join(contentStage, relativePath);
        await mkdir(path.dirname(destination), { recursive: true });
        await cp(absolutePath, destination);
        markdownById.set(relativePath.toLowerCase(), text);
        documents.push(toRecord(relativePath, text, commit));
      } else if (/^(resources|examples)\//.test(lowerPath) && !Object.hasOwn(assetRights.linkOnly, relativePath)) {
        const destination = path.join(assetStage, relativePath);
        await mkdir(path.dirname(destination), { recursive: true });
        await cp(absolutePath, destination);
      }
    }
  }

  await walk();
  for (const license of ["LICENSE", "LICENSE-CODE"]) {
    await cp(path.join(checkoutPath, license), path.join(assetStage, license));
  }
  const listedLectures = extractLectureLinks(sourceIndex);
  const documentById = new Map(documents.map((document) => [document.id.toLowerCase(), document]));
  const orderedLectures = listedLectures.map((item) => ({ ...item, document: documentById.get(item.path.toLowerCase()) })).filter((item) => item.document);
  const navigation = makeNavigation(documents, orderedLectures);
  validateSnapshot({ sourceFiles, sourceDirectories, documents, listedLectures, orderedLectures, markdownById, assetStage });
  const sourceSummary = {
    repository: lock.repository,
    commit,
    upstreamUrl: `https://github.com/${lock.repository}/tree/${commit}`,
    files: sourceFiles.sort(),
    directories: sourceDirectories.sort(),
    documents: documents.sort((a, b) => a.id.localeCompare(b.id)),
    navigation,
  };

  await writeFile(sourceIndexStage, `${JSON.stringify(sourceSummary, null, 2)}\n`, "utf8");
  await writeFile(sourceVersionStage, `${JSON.stringify({ repository: lock.repository, commit }, null, 2)}\n`, "utf8");
  await writeFile(lockStage, `${JSON.stringify({ repository: lock.repository, commit }, null, 2)}\n`, "utf8");
  await promoteSnapshot(targets);

  console.log(`Synced ${documents.length} Markdown pages from ${lock.repository}@${commit}.`);
  console.log(`Navigation: ${Object.keys(navigation).map((section) => `${section} (${navigation[section].length})`).join(", ")}`);
} finally {
  await Promise.all([
    rm(checkoutPath, { recursive: true, force: true, maxRetries: 3 }),
    rm(contentStage, { recursive: true, force: true, maxRetries: 3 }),
    rm(assetStage, { recursive: true, force: true, maxRetries: 3 }),
    rm(sourceIndexStage, { force: true }),
    rm(sourceVersionStage, { force: true }),
    rm(lockStage, { force: true }),
  ]);
}

function validateSnapshot({ sourceFiles, sourceDirectories, documents, listedLectures, orderedLectures, markdownById, assetStage }) {
  const fileIds = new Set(sourceFiles.map((item) => item.toLowerCase()));
  const directoryIds = new Set(sourceDirectories.map((item) => item.toLowerCase()));
  const documentIds = new Set(documents.map((item) => item.id.toLowerCase()));
  const requiredDocuments = ["README.md", "INDEX.md", "STUDY_GUIDE.md", "GLOSSARY.md"];
  const missingRequired = requiredDocuments.filter((id) => !documentIds.has(id.toLowerCase()));
  if (missingRequired.length) throw new Error(`Source snapshot is missing required documents: ${missingRequired.join(", ")}.`);
  if (!documents.length || !listedLectures.length || orderedLectures.length !== listedLectures.length) {
    throw new Error(`Source snapshot is incomplete: ${documents.length} documents, ${orderedLectures.length}/${listedLectures.length} indexed lectures.`);
  }

  const duplicateIds = findDuplicates(documents.map((item) => item.id.toLowerCase()));
  const duplicateRoutes = findDuplicates(documents.map((item) => item.route));
  if (duplicateIds.length || duplicateRoutes.length) {
    throw new Error(`Source snapshot has duplicate document IDs or routes: ${[...duplicateIds, ...duplicateRoutes].slice(0, 8).join(", ")}.`);
  }

  const brokenReferences = [];
  for (const [sourceId, text] of markdownById) {
    for (const reference of extractLocalReferences(text)) {
      if (typeof reference !== "string" || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\/)/i.test(reference)) continue;
      const pathname = reference.split(/[?#]/, 1)[0];
      if (!pathname) continue;
      let decodedPath;
      try {
        decodedPath = decodeURIComponent(pathname);
      } catch {
        brokenReferences.push(`${sourceId} → ${reference}`);
        continue;
      }
      const targetId = path.posix.normalize(path.posix.join(path.posix.dirname(sourceId), decodedPath)).toLowerCase();
      if (targetId === ".." || targetId.startsWith("../") || (!fileIds.has(targetId) && !directoryIds.has(targetId))) {
        brokenReferences.push(`${sourceId} → ${reference}`);
      }
    }
  }
  if (brokenReferences.length) {
    throw new Error(`Source snapshot has ${brokenReferences.length} unresolved local reference(s): ${brokenReferences.slice(0, 8).join("; ")}.`);
  }

  for (const sourceId of sourceFiles) {
    if (!/^(?:resources|examples)\//i.test(sourceId) || /\.md$/i.test(sourceId) || Object.hasOwn(assetRights.linkOnly, sourceId)) continue;
    if (!pathExistsSync(path.join(assetStage, sourceId))) throw new Error(`Source asset was not staged: ${sourceId}.`);
  }
  console.log(`Validated staged snapshot: ${documents.length} Markdown pages, ${listedLectures.length} indexed lectures, no duplicate routes or unresolved local references.`);
}

function extractLocalReferences(text) {
  const withoutFencedCode = text.replace(/^\s*(`{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?^\s*\1\s*$/gm, "");
  const references = [];
  const links = /!?\[[^\]]*\]\((<[^>]*>|[^)\r\n]*)\)/g;
  const definitions = /^\s*\[[^\]]+\]:\s*(<[^>]*>|\S+)/gm;
  const htmlAttributes = /(?:href|src)\s*=\s*["']([^"']+)["']/gi;
  for (const match of withoutFencedCode.matchAll(links)) references.push(cleanDestination(match[1]));
  for (const match of withoutFencedCode.matchAll(definitions)) references.push(cleanDestination(match[1]));
  for (const match of withoutFencedCode.matchAll(htmlAttributes)) references.push(match[1]);
  return references.filter(Boolean);
}

function cleanDestination(value) {
  const trimmed = value.trim();
  if (trimmed.startsWith("<") && trimmed.endsWith(">")) return trimmed.slice(1, -1);
  return trimmed.split(/\s+["']/, 1)[0];
}

function findDuplicates(values) {
  const seen = new Set();
  const duplicates = new Set();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return Array.from(duplicates);
}

async function promoteSnapshot(items) {
  const backedUp = [];
  const promoted = [];
  try {
    for (const item of items) {
      if (await exists(item.target)) {
        await rename(item.target, item.backup);
        backedUp.push(item);
      }
    }
    for (const item of items) {
      await rename(item.staged, item.target);
      promoted.push(item);
    }
  } catch (error) {
    for (const item of promoted.reverse()) await rm(item.target, { recursive: true, force: true });
    for (const item of backedUp.reverse()) await rename(item.backup, item.target);
    throw error;
  }

  await Promise.all(backedUp.map((item) => rm(item.backup, { recursive: true, force: true })));
}

function toRecord(id, text, revision) {
  const titleMatch = text.match(/^#\s+(.+)$/m);
  const rawTitle = titleMatch?.[1]?.trim() ?? path.posix.basename(id, ".md");
  const title = rawTitle
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*_]/g, "")
    .trim();
  const firstParagraph = text
    .replace(/^#.*$/m, "")
    .split(/\r?\n\s*\r?\n/)
    .map((part) => part.trim())
    .find((part) => part && !/^\[!?|^<a |^\*\*/.test(part) && !part.startsWith("---")) ?? "";
  const excerpt = firstParagraph.replace(/\s+/g, " ").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`]/g, "").slice(0, 210);
  const time = text.match(/\*\*Reading time:\*\*\s*(about\s+)?([^*\n]+)/i)?.[2]?.trim() ?? "";
  const course = title.match(/\bLecture\s+(\d+[a-z]?)\b/i)?.[1] ?? path.posix.basename(id).match(/^(\d+[a-z]?)-/i)?.[1] ?? null;
  const category = id.split("/")[0] ?? "reference";
  const route = routeForId(id);
  return {
    id,
    route,
    title,
    category,
    excerpt,
    readingTime: time,
    courseCode: course,
    sourceUrl: `https://github.com/bohr109/cs329z-learning-notes/blob/${revision}/${id}`,
  };
}

function routeForId(id) {
  const withoutExtension = id.replace(/\.md$/i, "");
  const normalized = withoutExtension
    .toLowerCase()
    .split("/")
    .map((segment) => segment.replaceAll(".", "-"))
    .join("/");
  const route = /(^|\/)readme$/i.test(normalized)
    ? normalized.replace(/(^|\/)readme$/i, "") || "overview"
    : normalized;
  return `/book/${route.replace(/\/$/, "")}/`;
}

function extractLectureLinks(indexText) {
  const section = indexText.split(/^## Lectures\s*$/m)[1]?.split(/^## Concepts\s*$/m)[0] ?? "";
  return Array.from(section.matchAll(/^\s*-\s+\[([^\]]+)\]\(([^)]+\.md)(?:#[^)]*)?\)/gm), (match) => ({ title: match[1], path: match[2] }));
}

function makeNavigation(documents, listedLectures) {
  const byId = new Map(documents.map((document) => [document.id.toLowerCase(), document]));
  const lectures = listedLectures.map((item) => byId.get(item.path.toLowerCase())).filter(Boolean);
  const lectureGroups = [];
  const grouped = new Map();
  for (const lecture of lectures) {
    const code = lecture.courseCode ?? lecture.title.match(/\bLecture\s+(\d+[a-z]?)\b/i)?.[1] ?? "";
    const parentNumber = code.match(/^(\d+)/)?.[1] ?? code;
    const parentCode = String(Number.parseInt(parentNumber, 10)).padStart(2, "0");
    if (!grouped.has(parentCode)) {
      const group = { code: parentCode, title: `Lecture ${parentCode}`, items: [] };
      grouped.set(parentCode, group);
      lectureGroups.push(group);
    }
    grouped.get(parentCode).items.push(lecture);
  }
  const concepts = documents.filter((document) => document.category === "concepts" && !document.id.toLowerCase().endsWith("/readme.md"));
  const fieldNotes = documents.filter((document) => document.category === "field-notes" && !document.id.toLowerCase().endsWith("/readme.md"));
  const examples = documents.filter((document) => document.category === "examples" && /\/README\.md$/i.test(document.id));
  const reference = documents.filter((document) => ["INDEX.md", "STUDY_GUIDE.md", "GLOSSARY.md", "LEARN_WITH_AGENT.md", "README.md"].includes(document.id));
  return {
    lectures: lectureGroups,
    concepts,
    fieldNotes,
    examples,
    reference,
  };
}

async function exists(targetPath) {
  try {
    await stat(targetPath);
    return true;
  } catch {
    return false;
  }
}

