const article = document.querySelector<HTMLElement>(".reader-prose");
if (article) {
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
