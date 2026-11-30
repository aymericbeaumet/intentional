import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PLATFORMS } from "../../docs/install-guides.ts";
import { build, HOMEPAGE, writeDist } from "../../src/compile/build.ts";
import { generateSite, type Index, renderDirectory, renderIndex } from "../../src/site/generate.ts";

const index: Index = {
  version: "1.2.3",
  homepage: HOMEPAGE,
  sites: [
    {
      id: "example",
      name: "Example <Site>",
      domains: ["example.com"],
      hosts: ["www.example.com"],
      intentional: [{ label: "Following", url: "https://www.example.com/following" }],
      policy: { allowed: ["Single posts"], blocked: ["Home feed"], limitations: ["No following URL"] },
    },
  ],
};
const html = renderIndex(index);
const directory = renderDirectory(index);

describe("website", () => {
  it("has an install section for every platform", () => {
    for (const platform of PLATFORMS) expect(html).toContain(`id="${platform.id}"`);
  });

  it("subscribes uBO with abp:subscribe and AdGuard with adguard:subscribe", () => {
    expect(html).toContain(
      `abp:subscribe?location=${encodeURIComponent(`${HOMEPAGE}ublock/intentional.txt`)}&amp;title=`,
    );
    expect(html).toContain(
      `adguard:subscribe?location=${encodeURIComponent(`${HOMEPAGE}adguard/intentional.txt`)}&amp;title=`,
    );
  });

  it("offers the uBO resources URL and the userscript", () => {
    expect(html).toContain(`${HOMEPAGE}ublock/scriptlets.js`);
    expect(html).toContain(`${HOMEPAGE}userscript/intentional.user.js`);
  });

  it("shows each site's policy, limits and intentional views, escaped", () => {
    expect(directory).toContain("Example &lt;Site&gt;");
    expect(directory).not.toContain("Example <Site>");
    expect(directory).toContain("https://www.example.com/following");
    expect(directory).toContain("No following URL");
    expect(directory).toContain(`${HOMEPAGE}brave/example.txt`);
  });

  it("explains leaving the native apps", () => {
    expect(html).toContain('id="apps"');
    expect(html).toContain('href="phone.html"');
  });
});

it("publishes the docs together with every distribution file at both subscription paths", () => {
  const root = mkdtempSync(join(tmpdir(), "intentional-site-"));
  try {
    const dist = join(root, "dist");
    const files = build([], { version: "1.2.3" });
    writeDist(files, dist);
    generateSite(dist);
    for (const [path, expected] of files) {
      for (const prefix of ["public", "public/dist"]) {
        expect(readFileSync(join(root, prefix, path), "utf8")).toBe(expected);
      }
    }
    for (const page of ["index.html", "sites.html", "phone.html", "advanced.html"]) {
      expect(readFileSync(join(root, "public", page), "utf8")).toContain('href="style.css"');
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
