import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { within } from "../../src/compile/rules.ts";
import { loadSites } from "../../src/sites.ts";

const sites = loadSites();

describe.each(sites)("$spec.name", (site) => {
  it("serves only hosts inside its domains", () => {
    for (const host of site.spec.hosts) expect(within(host, site.spec.domains), host).toBe(true);
  });

  it("points intentional views at its own hosts", () => {
    for (const view of site.spec.intentional) {
      expect(site.spec.hosts, view.url).toContain(new URL(view.url).hostname);
    }
  });

  it("uses every fixture file", () => {
    const routed = new Set(site.tests.fixtures.map((f) => f.file));
    const files = readdirSync(join(site.dir, "fixtures")).filter((f) => f.endsWith(".html"));
    expect(files.filter((f) => !routed.has(f))).toEqual([]);
  });

  it("says where in-app navigation must land", () => {
    for (const page of site.tests.pages) {
      if (page.steps) expect(page.expectUrl, page.name).toBeDefined();
    }
  });

  it("has fixture routes that compile and pages that hit them", () => {
    const patterns = site.tests.fixtures.map((f) => new RegExp(f.url));
    for (const page of site.tests.pages) {
      expect(
        patterns.some((p) => p.test(page.url)),
        `${page.name}: no fixture route matches ${page.url}`,
      ).toBe(true);
    }
  });
});
