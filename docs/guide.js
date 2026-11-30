function suggestedPlatform({ userAgent, platform, maxTouchPoints, brave }) {
  if (/iPhone|iPad|iPod/.test(userAgent) || (platform === "MacIntel" && maxTouchPoints > 1)) return "ios";
  if (brave) return /Android/.test(userAgent) ? "brave-android" : "brave";
  if (/Android/.test(userAgent)) return "android";
  if (/Firefox\//.test(userAgent)) return "firefox";
  if (/Chrom(?:e|ium)\/|Edg\//.test(userAgent)) return "chromium";
  if (/Safari\//.test(userAgent) && /Mac/.test(userAgent)) return "safari-mac";
  return "";
}

if (typeof document !== "undefined") {
  const select = document.querySelector("#platform");
  const guides = [...document.querySelectorAll("details.platform")];
  function show(id) {
    const known = guides.some((guide) => guide.id === id);
    for (const guide of guides) {
      guide.hidden = known && guide.id !== id;
      guide.open = known && guide.id === id;
    }
    select.value = known ? id : "";
  }
  function choose() {
    const hash = location.hash.slice(1);
    if (hash === "sites" || hash.startsWith("site-")) {
      location.replace(`sites.html${hash === "sites" ? "" : location.hash}`);
      return;
    }
    show(guides.some((g) => g.id === hash) ? hash : suggestedPlatform(navigator));
  }
  if (select) {
    document.querySelector("#picker").hidden = false;
    choose();
    window.addEventListener("hashchange", choose);
    select.addEventListener("change", () => {
      history.replaceState(null, "", `#${select.value || "install"}`);
      show(select.value);
    });
  }
  document.addEventListener("click", async (event) => {
    const button = event.target.closest?.("button[data-copy]");
    if (!button) return;
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
      button.textContent = "Copied";
    } catch {
      const range = document.createRange();
      range.selectNodeContents(button.previousElementSibling);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      button.textContent = "URL selected";
    }
  });
}
