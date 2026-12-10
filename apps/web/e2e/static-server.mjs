// A tiny static file server that behaves like GitHub Pages for the export in `out/` (ADR-029), so the
// e2e:pages smoke needs no new dependency. Usage: node e2e/static-server.mjs <dir> <port> <basePath>
// - serves <dir> under <basePath>; "/" redirects to <basePath>/
// - a folder without a trailing slash redirects to the slash form; a folder serves its index.html
// - "x" also tries "x.html"; anything else gets <dir>/404.html with status 404 (as Pages does)
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";

const [dirArg = "out", portArg = "3200", base = "/enzi-erp-backoffice"] = process.argv.slice(2);
const root = resolve(dirArg);
const port = Number(portArg);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".map": "application/json",
};

const isFile = (p) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};
const isDir = (p) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

function send(res, status, file) {
  res.writeHead(status, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" });
  createReadStream(file).pipe(res);
}

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = decodeURIComponent(url.pathname);
  if (path === "/" || path === base) {
    res.writeHead(301, { Location: `${base}/${url.search}` });
    return res.end();
  }
  if (!path.startsWith(`${base}/`)) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    return res.end("Not found");
  }
  const rel = normalize(path.slice(base.length)).replace(/^([/\\])+/, "");
  const target = join(root, rel);
  if (!target.startsWith(root)) {
    res.writeHead(403);
    return res.end();
  }
  if (isDir(target)) {
    if (!path.endsWith("/")) {
      res.writeHead(301, { Location: `${path}/${url.search}` });
      return res.end();
    }
    if (isFile(join(target, "index.html"))) return send(res, 200, join(target, "index.html"));
  }
  if (isFile(target)) return send(res, 200, target);
  if (isFile(`${target}.html`)) return send(res, 200, `${target}.html`);
  const notFound = join(root, "404.html");
  if (isFile(notFound)) return send(res, 404, notFound);
  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not found");
}).listen(port, () => console.log(`static export at http://localhost:${port}${base}/ from ${root}`));
