import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("the browser entries", () => {
	it("start with use client, so a Next server file can import them and render them as client parts", () => {
		for (const entry of ["../react/src/index.ts", "src/index.ts"])
			expect(readFileSync(join(process.cwd(), entry), "utf8").startsWith('"use client";\n')).toBe(
				true,
			);
	});
});
