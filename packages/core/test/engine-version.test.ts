import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ENGINE_VERSION } from "../src/engine/index";

const SRC = join(import.meta.dirname, "../src");
/**
 * Where answers are made: the engine, composing a tile's query, and shaping the answer a cache
 * keeps (its columns, marked rows and time buckets).
 */
const ENTRIES = ["engine/index.ts", "query/compose-tile.ts", "result/index.ts"];
const IMPORT = /(?:import|export)[^"']*from\s*["'](\.{1,2}\/[^"']+)["']/gu;

/** A relative import's file: the path itself, with ".ts", or its folder's index. */
function fileOf(from: string, spec: string): string | undefined {
	const base = resolve(dirname(from), spec);
	return [base, `${base}.ts`, join(base, "index.ts")].find(
		(path) => path.endsWith(".ts") && existsSync(path),
	);
}

/** Every source file the entries import, at any depth. */
function closure(): string[] {
	const seen = new Set<string>();
	const queue = ENTRIES.map((entry) => join(SRC, entry));
	for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
		if (seen.has(file)) continue;
		seen.add(file);
		const specs = [...readFileSync(file, "utf8").matchAll(IMPORT)].map((m) => m[1] ?? "");
		queue.push(...specs.flatMap((spec) => fileOf(file, spec) ?? []));
	}
	return [...seen].filter((file) => !file.endsWith("engine/version.ts")).toSorted();
}

function fingerprint(): string {
	const hash = createHash("sha256");
	for (const file of closure())
		hash.update(`${relative(SRC, file)}\n${readFileSync(file, "utf8")}\n`);
	return hash.digest("hex").slice(0, 16);
}

describe("the engine version", () => {
	it("is the fingerprint of the code that answers: change it, and cached answers are not read", () => {
		expect(ENGINE_VERSION, "Set ENGINE_VERSION in src/engine/version.ts to this value.").toBe(
			fingerprint(),
		);
	});

	it("covers every file the engine imports, the tenant and viewer rules among them", () => {
		expect(closure().map((file) => relative(SRC, file))).toEqual(
			expect.arrayContaining(["types/viewer.ts", "engine/run.ts", "query/compose-tile.ts"]),
		);
	});
});
