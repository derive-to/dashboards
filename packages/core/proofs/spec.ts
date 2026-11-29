import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { check } from "everystate";
import type { Primitive } from "../src/index";

/**
 * The TLA+ specs in /specs, checked by everystate (a TLA+ model checker, TLC's semantics).
 * Two ways in: `runBridge` evaluates a spec on a world this test builds from the TypeScript,
 * so the spec's theorems hold on the same cases the TypeScript is compared on; `runModel`
 * explores every reachable state of a spec with its own `.cfg`.
 */
const SPECS = fileURLToPath(new URL("../../../specs/", import.meta.url));

export function specSource(name: string): string {
	return readFileSync(join(SPECS, `${name}.tla`), "utf8");
}

/** A TLA+ expression for a value: text, whole numbers, booleans, arrays, sets and records. */
export function tla(value: unknown): string {
	if (typeof value === "string")
		return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
	if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
	if (typeof value === "number") return whole(value);
	if (Array.isArray(value)) return `<<${value.map((x) => tla(x)).join(", ")}>>`;
	if (value instanceof Set) return `{${[...value].map((x) => tla(x)).join(", ")}}`;
	if (typeof value === "object" && value !== null) return record(Object.entries(value));
	throw new TypeError(`no TLA+ form for ${String(value)}`);
}

function whole(n: number): string {
	if (!Number.isSafeInteger(n)) throw new TypeError(`not a whole number: ${n}`);
	return String(n);
}

function record(entries: [string, unknown][]): string {
	if (entries.length === 0) return "[x \\in {} |-> {}]";
	return `[${entries.map(([k, v]) => `${k} |-> ${tla(v)}`).join(", ")}]`;
}

/** A cell value as Values.tla writes it. Text is its code points, so it orders by code point. */
export function val(v: Primitive): string {
	if (v === null) return "Null";
	if (typeof v === "boolean") return `Bool(${tla(v)})`;
	if (typeof v === "number") return `Int(${tla(v)})`;
	// Code points, not graphemes: the oracle compares text by code point.
	if (typeof v === "string") return `Text(${tla(Array.from(v, (c) => c.codePointAt(0)))})`;
	throw new TypeError(`no TLA+ form for ${String(v)}`);
}

export type Bridge = {
	/** The spec modules it extends, from /specs (any module there can be extended). */
	extends: readonly string[];
	/** Definitions of the world: name -> TLA+ expression. */
	defs: Record<string, string>;
	/** Theorems by name: each a TLA+ formula that must be TRUE on the world. */
	theorems: Record<string, string>;
	/** Values to print, in order: each a TLA+ expression. */
	print: readonly string[];
	/** A configuration, for a spec that declares constants or variables. */
	config?: string;
};

/**
 * Evaluates a bridge module. Returns the theorems that do not hold (by name) and the printed
 * values, one line each.
 */
export function runBridge(b: Bridge): { failed: string[]; printed: string[] } {
	const names = Object.keys(b.theorems);
	const lines = [
		"---- MODULE Bridge ----",
		`EXTENDS ${[...b.extends, "TLC"].join(", ")}`,
		...Object.entries(b.defs).map(([name, expr]) => `${name} == ${expr}`),
		...b.print.map((expr) => `ASSUME PrintT(${expr})`),
		"FailedTheorems == {",
		names
			.map((name) => `    (IF ${b.theorems[name]} THEN {} ELSE {${tla(name)}})`)
			.join(" \\cup\n"),
		"}",
		"ASSUME PrintT(FailedTheorems)",
		"====",
	];
	const modules = Object.fromEntries(
		readdirSync(SPECS)
			.filter((file) => file.endsWith(".tla"))
			.map((file) => [file.slice(0, -4), specSource(file.slice(0, -4))]),
	);
	modules.Bridge = lines.join("\n");
	const printed: string[] = [];
	const { result } = check({
		root: "Bridge",
		modules,
		config: b.config ?? "",
		print: (line) => {
			printed.push(line);
		},
	});
	if (result.status !== "ok") throw new Error(`${result.status}: ${result.message ?? ""}`);
	const failedLine = printed.pop() ?? "";
	return { failed: [...failedLine.matchAll(/"([^"]+)"/gu)].map((m) => m[1] as string), printed };
}

const require = createRequire(import.meta.url);
const CLI = join(dirname(require.resolve("everystate")), "../bin/everystate.mjs");

export type ModelResult = { status: string; name?: string; distinct: number; trace?: unknown[] };

/**
 * Checks every reachable state of a spec with a configuration from /specs, on every core.
 * `source` replaces the spec's text (a mutant); it is checked in place of the file.
 */
export function runModel(spec: string, config: string, source?: string): ModelResult {
	const args = [CLI, "-json", "-workers", "auto", "-config", `${config}.cfg`];
	const run =
		source === undefined
			? spawnSync(process.execPath, [...args, `${spec}.tla`], { cwd: SPECS, encoding: "utf8" })
			: runMutant(args, spec, config, source);
	const last = run.stdout.trim().split("\n").at(-1) ?? "";
	if (!last.startsWith("{")) throw new Error(`everystate gave no result: ${run.stderr}`);
	return JSON.parse(last) as ModelResult;
}

function runMutant(args: string[], spec: string, config: string, source: string) {
	const dir = mkdtempSync(join(tmpdir(), "spec-mutant-"));
	writeFileSync(join(dir, `${spec}.tla`), source);
	copyFileSync(join(SPECS, `${config}.cfg`), join(dir, `${config}.cfg`));
	return spawnSync(process.execPath, [...args, `${spec}.tla`], { cwd: dir, encoding: "utf8" });
}

/** The spec's text with each replacement made; a replacement that does not apply throws. */
export function mutate(
	source: string,
	replacements: readonly (readonly [string, string])[],
): string {
	return replacements.reduce((text, [from, to]) => {
		if (!text.includes(from)) throw new Error(`the mutant no longer applies: ${from}`);
		return text.replace(from, to);
	}, source);
}
