import type { NextConfig } from "next";

const load = async (pages: string | undefined): Promise<NextConfig> => {
  vi.resetModules();
  if (pages === undefined) vi.stubEnv("GITHUB_PAGES", undefined as unknown as string);
  else vi.stubEnv("GITHUB_PAGES", pages);
  return (await import("./next.config")).default;
};

const exportKeys = ["output", "basePath", "assetPrefix", "trailingSlash", "images"] as const;

afterEach(() => vi.unstubAllEnvs());

describe("next.config (ADR-029)", () => {
  it("with GITHUB_PAGES=1 builds a static export under /enzi-erp-backoffice", async () => {
    const c = await load("1");
    expect(c.output).toBe("export");
    expect(c.basePath).toBe("/enzi-erp-backoffice");
    expect(c.assetPrefix).toBe("/enzi-erp-backoffice");
    expect(c.trailingSlash).toBe(true);
    expect(c.images?.unoptimized).toBe(true);
    expect(c.transpilePackages).toEqual(["@enzi/ui"]);
  });

  it("base path has a leading slash and no trailing slash (Next rejects a trailing one)", async () => {
    const c = await load("1");
    expect(c.basePath).toMatch(/^\/[^/]+$/);
  });

  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["0", "0"],
  ])("with GITHUB_PAGES %s sets none of the export options", async (_what, v) => {
    const c = await load(v);
    for (const k of exportKeys) expect(c[k]).toBeUndefined();
    expect(c.transpilePackages).toEqual(["@enzi/ui"]);
  });

  it("re-reads the env on a fresh import: pages, then normal, then pages again", async () => {
    expect((await load("1")).output).toBe("export");
    expect((await load(undefined)).output).toBeUndefined();
    expect((await load("1")).basePath).toBe("/enzi-erp-backoffice");
  });
});
