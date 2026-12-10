import { resolve } from "node:path";

// Edge cases for S1.19.5 / ADR-031: build-pages runs `next build` with GITHUB_PAGES=1, then flattens only on success.
// spawnSync and flattenExport are mocked; process.exit is stubbed to throw so the script stops where it would exit.

const spawnSync = vi.fn();
const flattenExport = vi.fn();

vi.mock("node:child_process", () => ({ spawnSync, default: { spawnSync } }));
vi.mock("./flatten-export.mjs", () => ({ flattenExport }));

class Exit extends Error {
  constructor(public code: number | undefined) {
    super(`exit ${code}`);
  }
}

let exit: ReturnType<typeof vi.spyOn>;
let log: ReturnType<typeof vi.spyOn>;

const run = async () => {
  vi.resetModules();
  // @ts-expect-error the script is plain JavaScript
  await import("./build-pages.mjs");
};

beforeEach(() => {
  spawnSync.mockReset();
  flattenExport.mockReset();
  flattenExport.mockReturnValue(5);
  exit = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
    throw new Exit(code);
  }) as never);
  log = vi.spyOn(console, "log").mockImplementation(() => {});
  delete process.env.GITHUB_PAGES;
});
afterEach(() => {
  exit.mockRestore();
  log.mockRestore();
  delete process.env.GITHUB_PAGES;
});

describe("build-pages.mjs", () => {
  it("runs next build once with GITHUB_PAGES=1 in the child env, keeping the parent env", async () => {
    process.env.BUILD_PAGES_EDGE_MARKER = "kept";
    spawnSync.mockReturnValue({ status: 0 });
    await run();
    expect(spawnSync).toHaveBeenCalledTimes(1);
    const [cmd, args, opts] = spawnSync.mock.calls[0];
    expect([cmd, ...args].join(" ")).toMatch(/next build/);
    expect(opts.env.GITHUB_PAGES).toBe("1");
    expect(opts.env.BUILD_PAGES_EDGE_MARKER).toBe("kept");
    expect(opts.stdio).toBe("inherit");
    delete process.env.BUILD_PAGES_EDGE_MARKER;
  });

  it("GITHUB_PAGES=1 wins even if the parent env has another value", async () => {
    process.env.GITHUB_PAGES = "0";
    spawnSync.mockReturnValue({ status: 0 });
    await run();
    expect(spawnSync.mock.calls[0][2].env.GITHUB_PAGES).toBe("1");
  });

  it("on success flattens <cwd>/out after the build, and does not exit non-zero", async () => {
    const order: string[] = [];
    spawnSync.mockImplementation(() => {
      order.push("build");
      return { status: 0 };
    });
    flattenExport.mockImplementation(() => {
      order.push("flatten");
      return 3;
    });
    await run();
    expect(order).toEqual(["build", "flatten"]);
    expect(flattenExport).toHaveBeenCalledWith(resolve("out"));
    expect(exit).not.toHaveBeenCalled();
    expect(log.mock.calls.flat().join(" ")).toContain("3");
  });

  it.each([1, 2, 137])("a failed build (status %i) exits with that code and never flattens", async (status) => {
    spawnSync.mockReturnValue({ status });
    await expect(run()).rejects.toEqual(new Exit(status));
    expect(flattenExport).not.toHaveBeenCalled();
  });

  it("a build killed by a signal (status null) exits 1 and never flattens", async () => {
    spawnSync.mockReturnValue({ status: null, signal: "SIGTERM" });
    await expect(run()).rejects.toEqual(new Exit(1));
    expect(flattenExport).not.toHaveBeenCalled();
  });

  it("a build that could not spawn (error, status null) exits non-zero and never flattens", async () => {
    spawnSync.mockReturnValue({ status: null, error: new Error("ENOENT") });
    await expect(run()).rejects.toBeInstanceOf(Exit);
    const code = (exit.mock.calls[0] as [number])[0];
    expect(code).not.toBe(0);
    expect(flattenExport).not.toHaveBeenCalled();
  });

  it("a flatten failure after a good build propagates (the script does not report success)", async () => {
    spawnSync.mockReturnValue({ status: 0 });
    flattenExport.mockImplementation(() => {
      throw new Error("No export folder at out");
    });
    await expect(run()).rejects.toThrow(/No export folder/);
  });
});
