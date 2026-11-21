import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("the browser entry", () => {
	it("starts with use client, so a Next server file can import it and render it as client parts", () => {
		expect(
			readFileSync(join(process.cwd(), "src/index.ts"), "utf8").startsWith('"use client";\n'),
		).toBe(true);
	});
});
