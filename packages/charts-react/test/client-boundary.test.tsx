import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// A Next server file imports the tiles and renders them as client parts only when the entry
// says it is one.

describe("the browser entry", () => {
	it("starts with use client, so a Next server file can import it and render it as a client part", () => {
		const entry = readFileSync(join(process.cwd(), "src/index.ts"), "utf8");
		expect(entry.startsWith('"use client";\n')).toBe(true);
	});
});
