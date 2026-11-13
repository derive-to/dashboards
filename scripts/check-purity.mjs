// The core package is pure: no I/O, no clock, no randomness, no shared mutable state.
// It uses a few standard libraries, each from exactly one file, or one directory, that owns it.
// This check fails the build when a source file breaks that.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = "packages/core/src";

/** Each allowed dependency and the one file that may import it. */
const OWNERS = new Map([
	["temporal-polyfill", "packages/core/src/time/temporal.ts"],
	["big.js", "packages/core/src/exact/decimal.ts"],
	["canonicalize", "packages/core/src/value/canonical.ts"],
	["zod", "packages/core/src/schema/"],
	["kysely", "packages/core/src/engine/sql.ts"],
]);

/**
 * An owner is a file, or a directory (ending in "/") whose files may all import it.
 * @param {string | undefined} owner @param {string} path
 */
function owns(owner, path) {
	return owner !== undefined && (owner.endsWith("/") ? path.startsWith(owner) : owner === path);
}

/** @param {string} path @param {string} code */
function strayImports(path, code) {
	const specifiers = [...code.matchAll(/\bfrom\s+["']([^."'][^"']*)["']/gu)].map((m) => m[1]);
	return specifiers
		.filter((name) => !owns(OWNERS.get(name ?? ""), relative(".", path)))
		.map(
			(name) =>
				`${relative(".", path)}: imports "${name}"; only ${OWNERS.get(name ?? "") ?? "nothing"} may`,
		);
}

const BANNED = [
	{ pattern: /\bimport\s*\(/u, why: "uses a dynamic import" },
	{ pattern: /\bDate\.now\b|\bnew Date\s*\(/u, why: "reads the clock; take `now` as an argument" },
	{
		pattern: /\bMath\.random\b|\bcrypto\./u,
		why: "uses randomness; take an id generator as an argument",
	},
	{ pattern: /\b(process|globalThis|window|document)\./u, why: "touches the environment" },
	{
		pattern: /\b(fetch|setTimeout|setInterval|queueMicrotask)\s*\(/u,
		why: "does I/O or scheduling",
	},
	{ pattern: /\bconsole\./u, why: "writes to the console" },
	{ pattern: /^(export\s+)?(let|var)\s/mu, why: "has module-level mutable state" },
	{
		pattern: /^(export\s+)?const\s+[\w$]+[^=\n]*=\s*new\s+(Weak)?(Map|Set)\b/mu,
		why: "has a module-level Map or Set (mutable state); use a frozen value or build it per call",
	},
	{
		pattern: /\bclass\s+\w+(?!\s+extends\s+Error)\s*\{/u,
		why: "declares a class that is not an Error",
	},
];

/** @param {string} dir @returns {string[]} */
function files(dir) {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return files(path);
		return path.endsWith(".ts") && !path.endsWith(".test.ts") ? [path] : [];
	});
}

/** Comments and string contents are not code. */
/** @param {string} text */
function codeOnly(text) {
	return text
		.replaceAll(/\/\*[\s\S]*?\*\//gu, "")
		.replaceAll(/\/\/.*$/gmu, "")
		.replaceAll(/`(?:\\.|[^`\\])*`/gu, "``");
}

const problems = files(ROOT).flatMap((path) => {
	const code = codeOnly(readFileSync(path, "utf8"));
	return [
		...strayImports(path, code),
		...BANNED.filter(({ pattern }) => pattern.test(code)).map(
			({ why }) => `${relative(".", path)}: ${why}`,
		),
	];
});

if (problems.length > 0) {
	console.error(`Purity check failed:\n${problems.map((p) => `  ${p}`).join("\n")}`);
	process.exit(1);
}
console.log(`Purity check passed: ${files(ROOT).length} core files are pure.`);
