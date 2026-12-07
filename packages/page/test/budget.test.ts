// @vitest-environment node
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { expect, it } from "vitest";
import { GLOBAL_OPTIONS } from "../scripts/global-options";

// The page script's budget: what it weighed when it shipped (286.1 kB gzipped, 7 December
// 2026), plus 5%. It holds React, React DOM, the kit's tiles, every chart kind and both
// stylesheets, so a page loads one file; a change that makes it heavier says so here.
const SHIPPED = 286.1 * 1024;
const BUDGET = Math.round(SHIPPED * 1.05);

it("keeps the page script within its budget, gzipped", async () => {
	const result = await build({ ...GLOBAL_OPTIONS, write: false, outfile: "page.global.js" });
	const bytes = Buffer.concat(result.outputFiles.map((f) => f.contents));
	expect(gzipSync(bytes).length).toBeLessThanOrEqual(BUDGET);
});
