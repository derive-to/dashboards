// Builds the page script, `dist/page.global.js`, which the package assembly ships as
// `derive-dashboards/dist/page/page.global.js`. Run after tsdown (which empties dist).
import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { GLOBAL_OPTIONS } from "./global-options.ts";

const outfile = new URL("../dist/page.global.js", import.meta.url).pathname;
await build({ ...GLOBAL_OPTIONS, outfile, write: true });
const bytes = await readFile(outfile);
const kb = (n: number) => `${(n / 1024).toFixed(1)} kB`;
process.stdout.write(`page.global.js: ${kb(bytes.length)}, ${kb(gzipSync(bytes).length)} gzip\n`);
