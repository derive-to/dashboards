import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "../../..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("the packaged filter-bar item", () => {
	it("carries the source as it is now (pnpm registry:build after changing it)", () => {
		const item = JSON.parse(read("registry/dist/filter-bar.json")) as {
			files: { path: string; content: string }[];
		};
		const stale = item.files.filter((f) => f.content !== read(f.path)).map((f) => f.path);
		expect(stale).toEqual([]);
	});
});
