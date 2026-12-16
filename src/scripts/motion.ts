const article = document.querySelector<HTMLElement>(".reader-prose");
if (article) {
  article.querySelectorAll<HTMLPreElement>("pre").forEach((pre) => {
    if (pre.querySelector(".code-copy")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "code-copy";
    button.textContent = "複製";
    button.setAttribute("aria-label", "複製程式碼");
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(
          (pre.querySelector("code")?.innerText ?? pre.innerText).replace(/\n$/, ""),
        );
        button.textContent = "已複製";
      } catch {
        button.textContent = "複製失敗";
      }
      window.setTimeout(() => {
        button.textContent = "複製";
      }, 1600);
    });
    pre.append(button);
  });

  article.querySelectorAll<HTMLImageElement>("img[data-animated-src]").forEach((image) => {
    const animatedSrc = image.dataset.animatedSrc;
    const posterSrc = image.getAttribute("src");
    if (!animatedSrc || !posterSrc) return;

    const button = document.createElement("button");
    button.className = "media-playback";
    button.type = "button";
    button.setAttribute("aria-pressed", "false");
    button.textContent = "播放動畫";

    let isPlaying = false;
    button.addEventListener("click", () => {
      isPlaying = !isPlaying;
      image.src = isPlaying ? animatedSrc : posterSrc;
      button.setAttribute("aria-pressed", String(isPlaying));
      button.textContent = isPlaying ? "停止動畫" : "播放動畫";
    });

    image.insertAdjacentElement("afterend", button);
  });
}
