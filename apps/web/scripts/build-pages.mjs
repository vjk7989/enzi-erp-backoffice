// The GitHub Pages build (ADR-029, ADR-031): a static export, then the segment files flattened. No dependency needed.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

import { flattenExport } from "./flatten-export.mjs";

const build = spawnSync("pnpm", ["exec", "next", "build"], { stdio: "inherit", shell: true, env: { ...process.env, GITHUB_PAGES: "1" } });
if (build.status !== 0) process.exit(build.status ?? 1);

const out = resolve("out");
console.log(`flatten-export: wrote ${flattenExport(out)} flat segment files in ${out}`);
