import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { ENGINE_VERSION } from "../src/engine/index";

const SRC = join(import.meta.dirname, "../src");
/** The folders whose code can change an answer. */
const ANSWERING = ["engine", "exact", "model", "policy", "query", "result", "time", "value"];

const filesIn = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory() ? filesIn(join(dir, entry.name)) : [join(dir, entry.name)],
	);

function fingerprint(): string {
	const hash = createHash("sha256");
	const files = ANSWERING.flatMap((dir) => filesIn(join(SRC, dir)))
		.filter((file) => file.endsWith(".ts") && !file.endsWith("engine/version.ts"))
		.toSorted();
	for (const file of files) hash.update(`${relative(SRC, file)}\n${readFileSync(file, "utf8")}\n`);
	return hash.digest("hex").slice(0, 16);
}

describe("the engine version", () => {
	it("is the fingerprint of the code that answers: change it, and cached answers are not read", () => {
		expect(ENGINE_VERSION, "Set ENGINE_VERSION in src/engine/version.ts to this value.").toBe(
			fingerprint(),
		);
	});
});
