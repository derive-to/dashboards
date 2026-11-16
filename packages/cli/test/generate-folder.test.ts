import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../src/index";

const io = (cwd: string) => ({ cwd, out: () => null, err: () => null });

describe("generate", () => {
	it("makes the folder of --out when a fresh app has none", async () => {
		const cwd = await mkdtemp(join(tmpdir(), "dd-gen-"));
		const out = ["generate", "--orm", "drizzle", "--out", "db/dashboards.ts"];
		expect(await run(out, io(cwd))).toBe(0);
		expect(await readFile(join(cwd, "db/dashboards.ts"), "utf8")).toContain("dd_");
	});
});
