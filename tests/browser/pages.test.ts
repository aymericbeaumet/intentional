import type { Browser, Page } from "puppeteer";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "../../src/compile/build.ts";
import { hostConfigs } from "../../src/redirect/emit.ts";
import { intentionalResolve } from "../../src/redirect/runtime.js";
import { loadSites } from "../../src/sites.ts";
import { AdguardHarness } from "./harness/adguard.ts";
import { runCase, waitUntilReady } from "./harness/checks.ts";
import { ensureUblock } from "./harness/extensions.ts";
import { legApplies, legs } from "./harness/legs.ts";
import { type ProxyServer, startProxy } from "./harness/proxy.ts";
import { routes } from "./harness/routes.ts";

const sites = loadSites();
const files = build(sites, { version: "0.0.0-test" });
const headless = process.env.HEADFUL !== "1";
const only = process.env.LEGS?.split(",");
const allLegs = legs({ files, headless }).filter((leg) => !only || only.includes(leg.name));

const redirected = (url: string) => {
  const u = new URL(url);
  const site = sites.find((s) => s.spec.hosts.includes(u.hostname));
  const config = site && hostConfigs(site)[u.hostname];
  return config ? intentionalResolve(u.pathname + u.search, config.redirects) !== null : false;
};

let proxy: ProxyServer;
beforeAll(async () => {
  await ensureUblock();
  proxy = await startProxy(routes(sites, files));
});
afterAll(async () => proxy?.close());

describe.each(allLegs)("$name", (leg) => {
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    browser = await leg.launch(proxy.port);
    page = await browser.newPage();
    await leg.preparePage(page);
    if (leg.target) await waitUntilReady(page, leg.redirects);
  });
  afterAll(async () => browser?.close());

  for (const site of sites) {
    const cases = site.tests.pages.filter((c) => legApplies(leg, site, c, redirected(c.url)));
    describe.runIf(cases.length > 0)(site.spec.name, () => {
      it.each(cases)("$name", async (c) => {
        // A fresh tab per case: no sessionStorage, history or page state carried over.
        const tab = await browser.newPage();
        try {
          await leg.preparePage(tab);
          const outcome = await runCase(tab, c, leg);
          expect(outcome.problems, `final URL: ${outcome.url}`).toEqual([]);
        } finally {
          await tab.close();
        }
      });
    });
  }

  if (leg.redirects && sites.some((site) => site.spec.id === "linkedin")) {
    it("stops both directions in a vertical video carousel and releases ordinary page scrolling", async () => {
      const tab = await browser.newPage();
      try {
        await leg.preparePage(tab);
        await tab.goto("https://www.linkedin.com/posts/someone_activity-7446956568174309376-DHmb");
        const inputs = await tab.evaluate(() => {
          const carousel = document.createElement("div");
          carousel.style.cssText = "height: 300px; overflow: auto; scroll-snap-type: y mandatory";
          carousel.innerHTML =
            '<section style="height:300px;scroll-snap-align:start"><video></video></section>'.repeat(2);
          document.body.append(carousel);
          const video = carousel.querySelector("video")!;
          const wheel = (deltaY: number) =>
            video.dispatchEvent(
              new WheelEvent("wheel", {
                deltaY,
                bubbles: true,
                cancelable: true,
              }),
            );
          const vertical = [wheel(150), wheel(-150)];
          carousel.style.scrollSnapType = "none";
          return [vertical, [wheel(150), wheel(-150)]];
        });
        expect(inputs).toEqual([
          [false, false],
          [true, true],
        ]);
      } finally {
        await tab.close();
      }
    });
  }

  if (sites.some((site) => site.spec.id === "x")) {
    it("can type and activate the quote Post button at phone width", async () => {
      const tab = await browser.newPage();
      try {
        await leg.preparePage(tab);
        await tab.setViewport({ width: 390, height: 844 });
        await tab.goto("https://x.com/compose/post?attachment_url=https://x.com/someone/status/123");
        await tab.type("#quote-text", "A quote");
        await tab.$eval("#quote-post", (button) => {
          button.addEventListener("click", () => button.setAttribute("data-activated", "yes"), {
            once: true,
          });
        });
        await tab.click("#quote-post");
        expect(await tab.$eval("#quote-post", (button) => button.getAttribute("data-activated"))).toBe("yes");
      } finally {
        await tab.close();
      }
    });
  }

  if (leg.redirects && sites.some((site) => site.spec.id === "x")) {
    it("guards both directions in a mounted X video overlay and releases the post when closed", async () => {
      const tab = await browser.newPage();
      try {
        await leg.preparePage(tab);
        await tab.goto("https://x.com/creator/status/123");
        const result = await tab.evaluate(() => {
          const overlay = document.createElement("section");
          overlay.dataset.testid = "vss-scroll-view";
          overlay.innerHTML = "<video></video>";
          const inactive = overlay.cloneNode(true) as HTMLElement;
          inactive.hidden = true;
          document.body.prepend(inactive);
          document.body.append(overlay);
          const allow = (el: Element, event: Event) => el.dispatchEvent(event);
          const keys = () =>
            ["ArrowDown", "ArrowUp", "PageDown", "PageUp"].map((key) =>
              allow(document.body, new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })),
            );
          const gestures = [-160, 160].map((delta) => {
            const opts = {
              pointerId: 1,
              isPrimary: true,
              pointerType: "touch",
              bubbles: true,
              cancelable: true,
            };
            const player = overlay.querySelector("video")!;
            allow(player, new PointerEvent("pointerdown", { ...opts, clientY: 250 }));
            const moved = allow(player, new PointerEvent("pointermove", { ...opts, clientY: 250 + delta }));
            allow(player, new PointerEvent("pointerup", { ...opts, clientY: 250 + delta }));
            return moved;
          });
          const opened = keys();
          overlay.hidden = true;
          return { opened, gestures, closed: keys() };
        });
        expect(result).toEqual({
          opened: [false, false, false, false],
          gestures: [false, false],
          closed: [true, true, true, true],
        });
      } finally {
        await tab.close();
      }
    });
  }

  if (!leg.redirects && sites.some((site) => site.spec.id === "x")) {
    it("locks X’s video scroller and lets the conversation scroll in both directions", async () => {
      const tab = await browser.newPage();
      try {
        await leg.preparePage(tab);
        await tab.goto("https://x.com/creator/status/123/mediaViewer");
        const read = await tab.evaluate(() => {
          const viewer = document.querySelector<HTMLElement>('[data-testid="vss-scroll-view"]')!;
          const replies = document.querySelector<HTMLElement>("#replies")!;
          return [120, 30, 0].map((offset) => {
            viewer.scrollTop = offset;
            replies.scrollTop = offset;
            return [viewer.scrollTop, replies.scrollTop];
          });
        });
        expect(read).toEqual([
          [0, 120],
          [0, 30],
          [0, 0],
        ]);
      } finally {
        await tab.close();
      }
    });
  }

  if (!leg.redirects && sites.some((site) => site.spec.id === "youtube")) {
    it("keeps the desktop Shorts carousel in place while comments scroll", async () => {
      const tab = await browser.newPage();
      try {
        await leg.preparePage(tab);
        await tab.goto("https://www.youtube.com/shorts/VzNb1yjNFxM");
        await tab.click("#short-comments summary");
        const positions = await tab.evaluate(() => {
          const carousel = document.querySelector<HTMLElement>("#shorts-container")!;
          const comments = document.querySelector<HTMLElement>("#comment-list")!;
          carousel.scrollTop = carousel.clientHeight;
          comments.scrollTop = 20;
          return [carousel.scrollTop, comments.scrollTop];
        });
        expect(positions).toEqual([0, 20]);
      } finally {
        await tab.close();
      }
    });
    if (leg.target === "ublock") {
      it.each(["www", "m"])("discards the preloaded queue on %s.youtube.com", async (host) => {
        const tab = await browser.newPage();
        try {
          await leg.preparePage(tab);
          await tab.goto(`https://${host}.youtube.com/shorts/VzNb1yjNFxM`);
          const queue = await tab.evaluate(() => {
            const key = "ytInitialReelWatchSequenceResponse";
            Reflect.set(window, key, JSON.stringify({ entries: [{ videoId: "next" }] }));
            return typeof Reflect.get(window, key);
          });
          expect(queue).toBe("undefined");
        } finally {
          await tab.close();
        }
      });
    }
  }

  for (const [site, url, player, guarded] of [
    ["instagram", "https://www.instagram.com/creator/reel/PhoneReel/", "#opened-video", true],
    ["instagram", "https://www.instagram.com/reel/SharedVideo/", "#reel-1-video", true],
    ["instagram", "https://www.instagram.com/reel/DgF28H6PcXh/", "#post-video", false],
    ["tiktok", "https://www.tiktok.com/following", "#selected-video", true],
    ["tiktok", "https://www.tiktok.com/@someone/photo/7000000000000000004", "#photo", true],
    ["tiktok", "https://www.tiktok.com/@tiktok/video/7106594312292453675", "#opened-video", true],
    ["tiktok", "https://www.tiktok.com/@someone/video/7000000000000000001", "#opened-video", true],
  ] as const) {
    if (leg.redirects && sites.some((s) => s.spec.id === site)) {
      it(`handles vertical input on ${url} according to the player layout`, async () => {
        const tab = await browser.newPage();
        try {
          await leg.preparePage(tab);
          await tab.goto(url, { waitUntil: "load" });
          const vertical = await tab.$eval(player, (el) =>
            [-130, 130].map((deltaY) =>
              el.dispatchEvent(new WheelEvent("wheel", { deltaY, bubbles: true, cancelable: true })),
            ),
          );
          expect(vertical).toEqual([!guarded, !guarded]);
          const horizontal = await tab.$eval(player, (el) =>
            el.dispatchEvent(new WheelEvent("wheel", { deltaX: 100, bubbles: true, cancelable: true })),
          );
          expect(horizontal).toBe(true);
        } finally {
          await tab.close();
        }
      });
    }
  }
  if (leg.redirects && sites.some((s) => s.spec.id === "facebook")) {
    it.each([
      ["www", 1280],
      ["m", 390],
    ] as const)("keeps a shared reel on %s.facebook.com while comments scroll", async (host, width) => {
      const tab = await browser.newPage();
      try {
        await tab.setViewport({ width, height: 780 });
        await leg.preparePage(tab);
        await tab.goto(`https://${host}.facebook.com/reel/1670082768131967`, { waitUntil: "load" });
        const results = await tab.evaluate(() => {
          const player = document.querySelector("video")!;
          const fire = (target: Element, event: Event) => target.dispatchEvent(event);
          const options = { bubbles: true, cancelable: true };
          const wheel = () => new WheelEvent("wheel", { ...options, deltaY: 120 });
          const touch = (type: string, y: number) => {
            const point = { clientX: 20, clientY: y };
            return Object.assign(new Event(type, options), {
              touches: type === "touchend" ? [] : [point],
              changedTouches: [point],
            });
          };
          // The viewer would consume these gestures to change the current card.
          let advances = 0;
          const next = () => {
            advances++;
          };
          for (const type of ["wheel", "touchend", "keydown"]) document.addEventListener(type, next);
          const mouse = fire(player, wheel());
          fire(player, touch("touchstart", 200));
          const move = fire(player, touch("touchmove", 80));
          const end = fire(player, touch("touchend", 80));
          const arrow = fire(document.body, new KeyboardEvent("keydown", { ...options, key: "ArrowDown" }));
          const pointer = (type: string, y: number) =>
            new PointerEvent(type, {
              ...options,
              pointerType: "touch",
              isPrimary: true,
              pointerId: 4,
              clientX: 20,
              clientY: y,
            });
          fire(player, pointer("pointerdown", 180));
          const drag = fire(player, pointer("pointermove", 70));
          const release = fire(player, pointer("pointerup", 65));
          const comments = document.querySelector<HTMLElement>("#reel-comments")!;
          const commentWheel = fire(comments, wheel());
          const scrollBoundary = getComputedStyle(comments).overscrollBehaviorY;
          const reelAdvances = advances;
          history.pushState({}, "", "/some-profile");
          const profileWheel = fire(player, wheel());
          history.replaceState({}, "", "/reel/1670082768131967");
          return {
            mouse,
            move,
            end,
            arrow,
            drag,
            release,
            commentWheel,
            scrollBoundary,
            reelAdvances,
            profileWheel,
            advances,
          };
        });
        expect(results).toEqual({
          mouse: false,
          move: false,
          end: false,
          arrow: false,
          drag: false,
          release: false,
          commentWheel: true,
          scrollBoundary: "contain",
          reelAdvances: 0,
          profileWheel: true,
          advances: 1,
        });
        await tab.focus("#reel-comments");
        await tab.keyboard.press("PageDown");
        await tab.waitForFunction(() => (document.querySelector("#reel-comments")?.scrollTop ?? 0) > 0, {
          timeout: 3000,
        });
        expect(new URL(tab.url()).pathname).toBe("/reel/1670082768131967");
      } finally {
        await tab.close();
      }
    });
  }

  if (leg.name === "adguard-base" && allLegs.some((l) => l.name === "adguard")) {
    const matched = AdguardHarness.matched;
    it("coverage: every cosmetic rule hides something on some fixture", () => {
      const cosmetic = (text: string) => /#[@$?]?#/.test(text) && !text.includes("#%#");
      const untested = sites.flatMap((site) =>
        (files.get(`adguard/${site.spec.id}.txt`) ?? "")
          .split("\n")
          .filter((line) => line && !line.startsWith("!") && cosmetic(line) && !matched.has(line))
          .map((line) => `${site.spec.id}: ${line}`),
      );
      expect(untested, "add a fixture element and a `hidden` check for these rules").toEqual([]);
    });
  }
});
