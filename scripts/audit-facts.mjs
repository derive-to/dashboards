// Facts for the engineering audit, and the few invariants CI enforces from them.
//
//   node scripts/audit-facts.mjs           print the facts as JSON
//   node scripts/audit-facts.mjs --check   fail when an invariant is broken
//
// Invariants:
//   key rules   each key rule keeps the laws or cases that check it
//   errors      every error code the core can raise is in docs/errors.md
//   lean        no `sorry` in the Lean kernel (proofs are a bonus, but must be sound)
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const CORE = "packages/core";
const ERRORS_DOC = "docs/errors.md";

/** The rules a wrong answer or a leaked row would come from, and what checks each. */
const KEY_RULES = {
	"access: tenant, policy and locks only narrow": [
		"laws/oracle.laws.test.ts",
		"conformance/cases-core.ts",
	],
	"filters: one truth table, nulls included": [
		"laws/filter.laws.test.ts",
		"laws/tree.laws.test.ts",
	],
	"exact numbers: no float, half-even, bounded": ["laws/exact.laws.test.ts"],
	"time: zones, buckets, ranges, comparisons": [
		"laws/time.laws.test.ts",
		"laws/zones.laws.test.ts",
		"laws/compare.laws.test.ts",
		"conformance/cases-zones.ts",
	],
	"grouping: top N, Other and totals add up": ["laws/levels.laws.test.ts"],
	"input: untrusted queries are parsed": ["laws/schema.laws.test.ts"],
};

/**
 * @param {string} dir
 * @param {(path: string) => boolean} keep
 * @returns {string[]}
 */
function files(dir, keep) {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return files(path, keep);
		return keep(path) ? [path] : [];
	});
}

/** @param {string} path */
function read(path) {
	return readFileSync(path, "utf8");
}

/** @param {string[]} paths */
function readAll(paths) {
	return paths.map((path) => read(path)).join("\n");
}

/** @param {string} text @param {RegExp} pattern */
function count(text, pattern) {
	return [...text.matchAll(pattern)].length;
}

/** @param {string} a @param {string} b */
function byText(a, b) {
	return a.localeCompare(b);
}

const CODE_PATTERNS = [
	/new OracleError\(\s*"([A-Z_]+)"/gu,
	/\bissue\(\s*"([A-Z_]+)"/gu,
	/\bwhen\([^;]*?"([A-Z][A-Z_]+)",/gu,
	/\bcode: "([A-Z_]+)"/gu,
	/^\t([A-Z][A-Z_]+): "/gmu,
];

/** Codes the core raises: oracle errors, model issues and error-code tables. */
function raisedCodes() {
	const code = readAll(files(join(CORE, "src"), (p) => p.endsWith(".ts")));
	const found = CODE_PATTERNS.flatMap((pattern) =>
		[...code.matchAll(pattern)].map((match) => match[1] ?? ""),
	);
	return [...new Set(found)].toSorted(byText);
}

/** @param {string[]} codes */
function undocumented(codes) {
	const doc = existsSync(ERRORS_DOC) ? read(ERRORS_DOC) : "";
	return codes.filter((code) => !new RegExp(`\\b${code}\\b`, "u").test(doc));
}

function missingChecks() {
	return Object.entries(KEY_RULES).flatMap(([rule, checks]) =>
		checks.filter((check) => !existsSync(join(CORE, check))).map((check) => `${rule}: ${check}`),
	);
}

function facts() {
	/** @param {string} path */
	const isSource = (path) => path.endsWith(".ts") && !path.endsWith("casefold-data.ts");
	const sizes = files(join(CORE, "src"), isSource)
		.map((path) => ({ file: relative(".", path), lines: read(path).split("\n").length }))
		.toSorted((a, b) => b.lines - a.lines);
	const lean = readAll(files("lean/Kernel", (p) => p.endsWith(".lean")));
	const laws = files(join(CORE, "laws"), (p) => p.endsWith(".test.ts"));
	const cases = readAll(files(join(CORE, "conformance"), (p) => /cases.*\.ts$/u.test(p)));
	const proofs = readAll(files(join(CORE, "proofs"), (p) => p.endsWith(".ts")));
	const codes = raisedCodes();
	return {
		source: {
			files: sizes.length,
			lines: sizes.reduce((total, file) => total + file.lines, 0),
			largest: sizes.slice(0, 5),
		},
		checks: {
			lawFiles: laws.length,
			lawCases: count(readAll(laws), /\bit\(/gu),
			conformanceCases: count(cases, /\bname: "/gu),
			exampleTestFiles: files(join(CORE, "test"), (p) => /\.test(?:-d)?\.ts$/u.test(p)).length,
		},
		bonusProofs: {
			leanTheorems: count(lean, /^theorem /gmu),
			leanSorry: count(lean, /\bsorry\b/gu),
			z3Proofs: count(proofs, /\bprove\(/gu),
		},
		keyRules: Object.keys(KEY_RULES),
		missingChecks: missingChecks(),
		errorCodes: codes.length,
		undocumentedCodes: undocumented(codes),
	};
}

const result = facts();
if (!process.argv.includes("--check")) {
	console.log(JSON.stringify(result, null, 2));
	process.exit(0);
}
const problems = [
	...result.missingChecks.map((missing) => `key rule lost its check: ${missing}`),
	...result.undocumentedCodes.map((code) => `${code} is raised, but ${ERRORS_DOC} omits it`),
	...(result.bonusProofs.leanSorry > 0 ? [`lean/ has ${result.bonusProofs.leanSorry} sorry`] : []),
];
if (problems.length > 0) {
	console.error(`Audit invariants failed:\n${problems.map((p) => `  ${p}`).join("\n")}`);
	process.exit(1);
}
console.log(
	`Audit invariants hold: ${result.keyRules.length} key rules checked, ${result.errorCodes} error codes documented.`,
);
