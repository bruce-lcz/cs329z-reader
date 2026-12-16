import { readFileSync } from "node:fs";
import { SKIP, visit } from "unist-util-visit";

export const assetRights = JSON.parse(readFileSync(new URL("../../content/asset-rights.json", import.meta.url), "utf8"));

function element(tagName, properties, children) {
  return { type: "element", tagName, properties, children };
}

function link(href, value) {
  return element("a", { href }, [{ type: "text", value }]);
}

const rawBase = process.env.SITE_BASE;
const BASE_PATH = rawBase === undefined ? "/cs329z-reader" : rawBase === "/" ? "" : rawBase.replace(/\/+$/, "");

function assetName(url) {
  const pathname = url.split(/[?#]/, 1)[0];
  const localPath = pathname.startsWith(`${BASE_PATH}/`) ? pathname.slice(BASE_PATH.length) : pathname;
  return localPath.startsWith("/upstream/") ? decodeURIComponent(localPath.slice("/upstream/".length)) : null;
}

function replaceExternalCaption(parent, index) {
  const caption = parent.children.slice(index + 1).find((child) => child.type === "element");
  const opening = caption?.children?.[0]?.children?.[0];
  if (caption?.tagName !== "p" || !opening?.value?.startsWith("Original diagram by OpenAI and Thrive Holdings, embedded from")) return;
  opening.value = "Original diagram by OpenAI and Thrive Holdings. See ";
  const ending = caption.children[0].children.at(-1);
  if (ending.type === "text") ending.value = ending.value.replace(/ The image is shown unchanged\.| If the external image does not load, follow the article link to that section\./g, "");
}

const slideExamples = new Map([
  ["def extract_phone_number(text):", 25],
  ["aws ec2 run-instances", 31],
  ["my-task/", 43],
]);

const piSource = "https://github.com/earendil-works/pi/blob/";

export function remarkSlideExamples() {
  return (tree, file) => {
    const filename = file.history?.at(-1) ?? file.path ?? "";
    if (!filename.endsWith("10-evaluating-agents-terminal-bench-and-harbor.md")) return;

    visit(tree, "code", (node, index, parent) => {
      const code = node.value.trimStart();
      const page = [...slideExamples].find(([start]) => code.startsWith(start))?.[1];
      if (!page || !parent || index === undefined) return;
      parent.children[index] = {
        type: "paragraph",
        children: [{
          type: "link",
          url: `https://web.stanford.edu/class/cs329z/slides/lecture10.pdf#page=${page}`,
          children: [{ type: "text", value: `查看原始範例（課程投影片第 ${page} 頁）` }],
        }],
      };
      return SKIP;
    });
  };
}

export function rehypeAssetRights() {
  return (tree, file) => {
    const filename = file.history?.at(-1) ?? file.path ?? "";
    const lecture6 = filename.endsWith("06-agent-design-patterns-and-scaffolds.md");

    visit(tree, "element", (node, index, parent) => {
      if (!parent || index === undefined) return;

      const image = node.tagName === "img" ? node : ["a", "picture"].includes(node.tagName)
        ? node.children.find((child) => child.tagName === "img") : null;
      const url = image?.properties?.src;
      if (typeof url !== "string") {
        if (node.tagName === "a" && typeof node.properties.href === "string") {
          const original = assetRights.linkOnly[assetName(node.properties.href)];
          if (original) node.properties.href = original;
          if (lecture6 && node.properties.href === `${piSource}main/LICENSE`) node.properties.href = `${BASE_PATH}/licenses/pi.txt`;
          if (lecture6 && node.properties.href === `${piSource}main/packages/coding-agent/docs/compaction.md#how-it-works`) {
            node.properties.href = `${piSource}v0.52.0/packages/coding-agent/docs/compaction.md`;
          }
        }
        return;
      }

      if (node.tagName === "a" && url.startsWith("https://img.shields.io/badge/")) {
        node.children = [{ type: "text", value: image.properties.alt }];
        return SKIP;
      }

      const name = assetName(url);
      const original = assetRights.linkOnly[name] ?? assetRights.external[url.split(/[?#]/, 1)[0]];
      if (original) {
        const label = image.properties.alt ? `查看原始圖表：${image.properties.alt}` : "查看原始圖表";
        const sourceLink = link(original, label);
        if (node.tagName === "picture") replaceExternalCaption(parent, index);
        parent.children[index] = node.tagName === "picture" ? element("p", {}, [sourceLink]) : sourceLink;
        return SKIP;
      }

      const rights = assetRights.republished[name];
      if (!rights) return;
      const credit = element("small", { className: ["figure-credit"] }, [
        link(rights.source, "原始來源"),
        { type: "text", value: " · " },
        link(rights.licenseUrl, rights.license),
        { type: "text", value: ` · ${rights.change}` },
      ]);
      parent.children[index] = element("span", {}, [node, credit]);
      return SKIP;
    });
  };
}
