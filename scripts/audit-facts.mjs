// Facts for the engineering audit, and the few invariants CI enforces from them.
//
//   node scripts/audit-facts.mjs           print the facts as JSON
//   node scripts/audit-facts.mjs --check   fail when an invariant is broken
//
// Invariants:
//   key rules   each key rule keeps the laws or cases that check it
//   specs       every TLA+ spec in specs/ is checked by a proof (proofs are a bonus, but must run)
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import {
	BASE_ERROR_CODES,
	CATALOG_ISSUES,
	DOCUMENT_REFUSALS,
	MODEL_ISSUES,
	QUERY_REFUSALS,
	RESULT_WARNINGS,
} from "../packages/core/src/error/codes.ts";

const CORE = "packages/core";

/** The rules a wrong answer or a leaked row would come from, and what checks each. */
const KEY_RULES = {
	"access: tenant, policy and locks only narrow": [
		"proofs/kernel.proof.ts",
		"proofs/policy.proof.ts",
		"laws/oracle.laws.test.ts",
		"conformance/cases-core.ts",
		"test/assert-plan.test.ts",
	],
	"columns: a column a viewer is refused reaches them by no member that reads it and no way of reading":
		[
			"proofs/fields.proof.ts",
			"laws/sensitive.laws.test.ts",
			"test/records-model.test.ts",
			"../derive-dashboards/test/column-access.laws.test.ts",
			"../derive-dashboards/test/grant.laws.test.ts",
			"../derive-dashboards/test/every-read.test.ts",
			"../derive-dashboards/test/records-order-kept.test.ts",
		],
	"engines: Postgres gives the oracle's answers": [
		"conformance/engine.test.ts",
		"laws/engine.laws.test.ts",
	],
	"filters: one truth table, nulls included": [
		"laws/filter.laws.test.ts",
		"laws/tree.laws.test.ts",
		"laws/engine-number.laws.test.ts",
	],
	"exact numbers: no float, half-even, bounded": ["laws/exact.laws.test.ts"],
	"time: zones, buckets, ranges, comparisons": [
		"laws/time.laws.test.ts",
		"laws/zones.laws.test.ts",
		"laws/compare.laws.test.ts",
		"conformance/cases-zones.ts",
		"laws/engine-time.laws.test.ts",
		"laws/time-axis.laws.test.ts",
		"../derive-dashboards/test/answer-time.test.ts",
	],
	"grouping: top N, Other and totals add up": [
		"laws/levels.laws.test.ts",
		"laws/segments.laws.test.ts",
		"laws/engine-split.laws.test.ts",
		"laws/additive.laws.test.ts",
	],
	"custom sources: every access term reaches the host bound; the reference source gives the oracle's answers":
		[
			"laws/custom.laws.test.ts",
			"laws/custom-seam.laws.test.ts",
			"laws/custom-records.laws.test.ts",
			"conformance/custom.test.ts",
			"test/conformance-kit.test.ts",
		],
	"sql sources: a source's own query answers as the rows it selects, under the same access": [
		"laws/sql-source.laws.test.ts",
		"laws/engine-tenant.laws.test.ts",
	],
	"drill: a drill only narrows its tile, lists the rows its number counts, and opens only for the viewer it was given to":
		[
			"laws/drill.laws.test.ts",
			"laws/drill-semantics.laws.test.ts",
			"laws/drill-engine.laws.test.ts",
			"conformance/cases-drill.ts",
			"../derive-dashboards/test/drill-guard.test.ts",
			"../derive-dashboards/test/drill-foreign.test.ts",
			"../derive-dashboards/test/drill-other-link.test.ts",
			"../derive-dashboards/test/drill-noninterference.test.ts",
		],
	"input: untrusted queries are parsed": ["laws/schema.laws.test.ts"],
	"model: a field the library does not know is refused, never read as absent": [
		"laws/model-fields.laws.test.ts",
		"test/model-fields.test.ts",
		"test/model-fields.test-d.ts",
		"laws/own-names.laws.test.ts",
	],
	"compose: picks checked against controls, lock kept apart": [
		"test/compose-tile.test.ts",
		"laws/control-fields.laws.test.ts",
	],
	"handler: no tile, record or value crosses a tenant or policy": [
		"../../examples/acme/test/tenancy.test.ts",
		"../../examples/acme/test/numbers.test.ts",
		"../derive-dashboards/test/endpoints.test.ts",
	],
	"cache: an answer is shared only by requests that bind alike": [
		"../derive-dashboards/test/endpoints.test.ts",
	],
	"store: reads stay in their tenant; one schema, made from one definition": [
		"../derive-dashboards/src/testing/adapter-suite.ts",
		"../derive-dashboards/test/postgres-store.test.ts",
	],
	"catalog: keys and joins proven against the database": ["../cli/test/cli.test.ts"],
	"drafts: an edit applies once, on the revision it names; a lost race is answered, never lost": [
		"../derive-dashboards/test/drafts.test.ts",
		"../derive-dashboards/test/draft-safety.test.ts",
		"../derive-dashboards/test/retry.test.ts",
		"../derive-dashboards/test/history.test.ts",
		"../derive-dashboards/test/restore.test.ts",
		"test/document-edit.test.ts",
		"proofs/document.proof.ts",
	],
	"publish: a retry, a lost reply or another author never loses an edit or makes a second version":
		["proofs/models.proof.ts"],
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

/** Codes in the registry; the type checker refuses any other, and the doc is generated from it. */
const ERROR_CODES = new Set(
	[
		BASE_ERROR_CODES,
		CATALOG_ISSUES,
		DOCUMENT_REFUSALS,
		MODEL_ISSUES,
		QUERY_REFUSALS,
		RESULT_WARNINGS,
	].flatMap((family) => Object.keys(family)),
);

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
	const specs = files("specs", (p) => p.endsWith(".tla"));
	const laws = files(join(CORE, "laws"), (p) => p.endsWith(".test.ts"));
	const cases = readAll(files(join(CORE, "conformance"), (p) => /cases.*\.ts$/u.test(p)));
	const proofs = readAll(files(join(CORE, "proofs"), (p) => p.endsWith(".ts")));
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
			specs: specs.length,
			// Promises checked: theorems a proof asserts on its world, ASSUMEs, and each config's
			// invariants and properties.
			specTheorems:
				count(proofs, /^\t\t[A-Z]\w+: "/gmu) +
				count(readAll(specs), /^ASSUME /gmu) +
				count(readAll(files("specs", (p) => p.endsWith(".cfg"))), /^(?:INVARIANT|PROPERTY) /gmu),
			mutants: count(proofs, /\bbreaks\(/gu),
			uncheckedSpecs: specs
				.map((path) => relative("specs", path).slice(0, -".tla".length))
				.filter((name) => !proofs.includes(`"${name}"`)),
		},
		keyRules: Object.keys(KEY_RULES),
		missingChecks: missingChecks(),
		errorCodes: ERROR_CODES.size,
	};
}

const result = facts();
if (!process.argv.includes("--check")) {
	console.log(JSON.stringify(result, null, 2));
	process.exit(0);
}
const problems = [
	...result.missingChecks.map((missing) => `key rule lost its check: ${missing}`),
	...result.bonusProofs.uncheckedSpecs.map((name) => `specs/${name}.tla is checked by no proof`),
];
if (problems.length > 0) {
	console.error(`Audit invariants failed:\n${problems.map((p) => `  ${p}`).join("\n")}`);
	process.exit(1);
}
console.log(
	`Audit invariants hold: ${result.keyRules.length} key rules checked, ${result.errorCodes} error codes in the registry.`,
);
