import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PLATFORMS, type Setup, type Step } from "../../docs/install-guides.ts";
import { BLOCKERS } from "../compile/build.ts";
import type { SiteSpec, Target } from "../model.ts";

export interface Index {
  version: string;
  homepage: string;
  sites: SiteSpec[];
}

const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const listUrl = (index: Index, target: Target, id = "intentional") => `${index.homepage}${target}/${id}.txt`;
const listTitle = (target: Target) => `Intentional (${BLOCKERS[target]})`;

function subscribeHref(index: Index, target: Target): string {
  const query = `location=${encodeURIComponent(listUrl(index, target))}&title=${encodeURIComponent(listTitle(target))}`;
  return target === "adguard" ? `adguard:subscribe?${query}` : `abp:subscribe?${query}`;
}

function copyable(value: string): string {
  return `<span class="copy"><code>${escapeHtml(value)}</code><button type="button" data-copy="${escapeHtml(value)}">Copy</button></span>`;
}

function renderStep(index: Index, step: Step): string {
  if (typeof step === "string") return `<li>${escapeHtml(step)}</li>`;
  if ("href" in step) return `<li><a href="${escapeHtml(step.href)}">${escapeHtml(step.text)}</a></li>`;
  if ("subscribe" in step) {
    const target = step.subscribe;
    return `<li>${escapeHtml(step.text)}<br><a class="button" href="${escapeHtml(subscribeHref(index, target))}">Subscribe with ${escapeHtml(BLOCKERS[target])}</a> <details><summary>Add the URL manually</summary><p>${target === "ublock" ? "Open the uBlock Origin dashboard → Filter lists → Import. Paste this URL and apply changes." : "Open AdGuard → Filters → Custom filters. Add this URL and enable Trusted."}</p>${copyable(listUrl(index, target))}</details></li>`;
  }
  if ("copy" in step) {
    const value =
      step.copy === "ublock-resources" ? `${index.homepage}ublock/scriptlets.js` : listUrl(index, step.copy);
    return `<li>${escapeHtml(step.text)}<br>${copyable(value)}</li>`;
  }
  const url = `${index.homepage}userscript/intentional.user.js`;
  return `<li>${escapeHtml(step.text)}<br><a class="button" href="${escapeHtml(url)}">Install the userscript</a></li>`;
}

const renderSetup = (index: Index, setup: Setup, tag = "h4") =>
  `<${tag}>${escapeHtml(setup.title)}</${tag}><ol>${setup.steps.map((s) => renderStep(index, s)).join("")}</ol>`;

const list = (items: string[]) => `<ul>${items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul>`;

function renderSite(index: Index, site: SiteSpec): string {
  const lists = (["ublock", "adguard", "brave"] as const)
    .map((t) => `<a href="${escapeHtml(listUrl(index, t, site.id))}">${escapeHtml(BLOCKERS[t])}</a>`)
    .join(" · ");
  const views = site.intentional
    .map(
      (v) => `<a href="${escapeHtml(v.url)}">${escapeHtml(v.label)}</a> <small>${escapeHtml(v.url)}</small>`,
    )
    .join("<br>");
  return `<article id="site-${escapeHtml(site.id)}">
  <h3>${escapeHtml(site.name)}</h3>
  <p class="views"><strong>Bookmark or add to your home screen:</strong><br>${views}</p>
  <div class="columns">
    <div><h4>Still there</h4>${list(site.policy.allowed)}</div>
    <div><h4>Gone</h4>${list(site.policy.blocked)}</div>
  </div>
  ${site.policy.limitations?.length ? `<h4>Limits</h4>${list(site.policy.limitations)}` : ""}
  <p><small>Only this site: ${lists}</small></p>
</article>`;
}

const docs = join(import.meta.dirname, "../../docs");
const template = (name: string) => readFileSync(join(docs, name), "utf8");

export function renderIndex(index: Index): string {
  const options = [
    '<option value="">Choose a browser</option>',
    ...PLATFORMS.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`),
  ].join("");
  const guides = PLATFORMS.map((p) => {
    const included = p.id === "chromium" || p.id === "safari-mac";
    const playback =
      p.id === "brave-android"
        ? '<p>Brave on Android supports the basic list. For Facebook swipe protection use <a href="#android">Firefox for Android</a>.</p>'
        : included
          ? "<p>Trusted mode includes the playback script.</p>"
          : `<details open><summary>Enable playback protection for shared videos</summary>
      <p>Complete this step to stop swiping to another video. Shared X videos open at their post and YouTube Shorts open in the regular player.</p>
      ${renderSetup(index, p.redirects)}</details>`;
    const extra = p.alternatives.length
      ? `<a href="advanced.html#${p.id}">Other setups for this browser</a>`
      : "";
    return `<details class="platform" id="${p.id}" name="platform-guide"><summary>${escapeHtml(p.name)}</summary>
      ${renderSetup(index, p.recommended, "h3")}${playback}
      ${p.notes?.length ? list(p.notes) : ""}${extra}</details>`;
  }).join("\n");
  return template("index.html")
    .replace("<!-- options -->", () => options)
    .replace("<!-- guides -->", () => guides);
}

export function renderDirectory(index: Index): string {
  return template("sites.html").replace(
    "<!-- directory -->",
    () =>
      `<nav aria-label="Browse sites">${index.sites.map((site) => `<a href="#site-${escapeHtml(site.id)}">${escapeHtml(site.name)}</a>`).join(" ")}</nav>` +
      index.sites.map((site) => renderSite(index, site)).join("\n"),
  );
}

/** Assemble the Pages artifact. Keep the original subscription paths working. */
export function generateSite(dist: string): void {
  const index = JSON.parse(readFileSync(join(dist, "index.json"), "utf8")) as Index;
  const output = join(dirname(dist), "public");
  rmSync(output, { recursive: true, force: true });
  mkdirSync(output, { recursive: true });
  cpSync(docs, output, { recursive: true, filter: (source) => !source.endsWith(".ts") });
  cpSync(dist, output, { recursive: true });
  cpSync(dist, join(output, "dist"), { recursive: true });
  writeFileSync(join(output, "index.html"), renderIndex(index));
  writeFileSync(join(output, "sites.html"), renderDirectory(index));
  const alternatives = PLATFORMS.filter((p) => p.alternatives.length)
    .map(
      (p) =>
        `<section id="${p.id}"><h2>${escapeHtml(p.name)}</h2>${p.alternatives.map((setup) => renderSetup(index, setup, "h3")).join("")}</section>`,
    )
    .join("\n");
  writeFileSync(
    join(output, "advanced.html"),
    template("advanced.html").replace("<!-- alternatives -->", () => alternatives),
  );
  console.log(`built public/ with install guides, ${index.sites.length} sites and the downloadable lists`);
}
