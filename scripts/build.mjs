import { build } from "esbuild";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { manifest } from "./manifest.mjs";

const e2e = process.argv.includes("--e2e");
const out = e2e ? "dist-e2e" : "dist";

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const common = { bundle: true, minify: !e2e, sourcemap: false, target: "chrome120", legalComments: "none", logLevel: "warning" };
await build({ ...common, entryPoints: { popup: "src/popup/main.tsx" }, format: "esm", outdir: out, jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' } });
await build({ ...common, entryPoints: { content: "src/content/content.ts" }, format: "iife", outdir: out });
await cp("static/popup.html", `${out}/popup.html`);
await cp("src/popup/popup.css", `${out}/popup.css`);
await writeFile(`${out}/manifest.json`, JSON.stringify(manifest({ e2e }), null, 2) + "\n");
console.log(`built ${out}/ (${e2e ? "e2e: adds http://127.0.0.1/*" : "release"})`);
