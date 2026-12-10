// Next's static export writes segment payloads nested (`__next.<group>/<a>/<b>/__PAGE__.txt`) when it is built on Windows,
// but the browser asks for them flat (`__next.<group>.<a>.<b>.__PAGE__.txt`) in the same folder, so every prefetch 404s
// and the page stays blank (ADR-031). This copies each nested file to its flat name. Safe to run again.
// Usage: node scripts/flatten-export.mjs <outDir>
import { copyFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Returns how many flat files were written. */
export function flattenExport(outDir) {
  let copied = 0;

  const copyNested = (dir, parts, parent) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        copyNested(full, [...parts, name], parent);
      } else {
        const flat = join(parent, [...parts, name].join("."));
        copyFileSync(full, flat);
        copied++;
      }
    }
  };

  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (!statSync(full).isDirectory()) continue;
      if (name.startsWith("__next.")) copyNested(full, [name], dir);
      else walk(full);
    }
  };

  if (!existsSync(outDir)) throw new Error(`No export folder at ${outDir}`);
  walk(outDir);
  return copied;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? "out");
  console.log(`flatten-export: wrote ${flattenExport(dir)} flat segment files in ${dir}`);
}
