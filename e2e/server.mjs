/**
 * Serves the synthetic test forms on 127.0.0.1 (the only extra host the e2e
 * build may touch). /cross-origin embeds a frame from "localhost", which the
 * extension has no permission for.
 */
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 4317);
const bundle = await build({
  entryPoints: ["e2e/react-form.tsx"],
  bundle: true,
  write: false,
  format: "esm",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "warning",
});
const reactJs = bundle.outputFiles[0].text;

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const send = (type, body, status = 200) => {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
    res.end(body);
  };
  try {
    if (url.pathname === "/react") return send("text/html", page("Software Engineer at Example Co", `<div id="root"></div><script type="module" src="/react.js"></script>`));
    if (url.pathname === "/react.js") return send("text/javascript", reactJs);
    if (url.pathname === "/embedded") return send("text/html", page("Careers | Example Co", `<h1>Careers</h1><iframe id="frame" src="/fixtures/greenhouse-style.html" width="800" height="900"></iframe>`));
    if (url.pathname === "/cross-origin") return send("text/html", page("Careers | Example Co", `<iframe id="frame" src="http://localhost:${PORT}/fixtures/greenhouse-style.html" width="800" height="900"></iframe>`));
    const m = url.pathname.match(/^\/fixtures\/([a-z-]+\.html)$/);
    if (m) return send("text/html", page(m[1], await readFile(`test/fixtures/${m[1]}`, "utf8")));
    send("text/plain", "not found", 404);
  } catch (e) {
    send("text/plain", String(e), 500);
  }
}).listen(PORT, "0.0.0.0", () => console.log(`e2e server on http://127.0.0.1:${PORT}`));
