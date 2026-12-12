import sharp from "sharp";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const assetRoot = path.join(projectRoot, "public", "upstream");
let prepared = 0;

async function walk(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }

  for (const entry of entries) {
    const source = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await walk(source);
      continue;
    }
    if (!entry.isFile() || !/\.gif$/i.test(entry.name)) continue;

    const poster = source.replace(/\.gif$/i, ".poster.webp");
    await sharp(source, { page: 0, pages: 1 })
      .webp({ quality: 84 })
      .toFile(poster);
    prepared += 1;
  }
}

await walk(assetRoot);
console.log(`Prepared ${prepared} static preview${prepared === 1 ? "" : "s"} for upstream GIFs.`);
