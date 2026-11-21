// Writes docs/errors.md from the one registry, packages/core/src/error/codes.ts.
//
//   node scripts/generate-errors-doc.mjs           write the file
//   node scripts/generate-errors-doc.mjs --check   fail when the file is out of date
import { readFileSync, writeFileSync } from "node:fs";
import {
	BASE_ERROR_CODES,
	CATALOG_ISSUES,
	DOCUMENT_REFUSALS,
	DRILL_REASONS,
	MODEL_ISSUES,
	QUERY_REFUSALS,
	RESULT_WARNINGS,
	START_REFUSALS,
} from "../packages/core/src/error/codes.ts";

const OUT = "docs/errors.md";

/** @type {[string, string, Record<string, string>][]} */
const SECTIONS = [
	[
		"Model checks",
		"Returned by `validateModel`, and thrown by `defineModel` as a `ModelError` whose `issues` lists them.",
		MODEL_ISSUES,
	],
	[
		"Catalog checks",
		"Returned by `checkCatalog` and `derive-dashboards check`: the model against the database.",
		CATALOG_ISSUES,
	],
	[
		"Query refusals",
		"A query the engines refuse. The oracle refuses the same ones with `OracleError`.",
		QUERY_REFUSALS,
	],
	[
		"Result warnings",
		"An answer that came back, with something the viewer should know. In the receipt's `warnings`.",
		RESULT_WARNINGS,
	],
	[
		"Dashboard edits",
		"Why an edit to a dashboard is refused: by the document reducer, or, for a display option or a filter's fields (`DISPLAY_INVALID`, `CONTROL_FIELD`), as an issue inside `EDIT_REFUSED`.",
		DOCUMENT_REFUSALS,
	],
	[
		"Start-up refusals",
		"Why `deriveDashboards` refuses to start: `StartError.code`, with every problem at its path in `issues`. A code dashboard's document is refused as `DOCUMENT_INVALID` (`DashboardDocumentError`, a kind of `StartError`).",
		START_REFUSALS,
	],
	[
		"Drill reasons",
		"Why a drill cannot show a view, or a mark does not open: `DrillCan.code`. Not an error; the panel shows the reason.",
		DRILL_REASONS,
	],
	[
		"Runtime errors",
		"Returned to a client by the request handler. Plugins add their own.",
		Object.fromEntries(Object.entries(BASE_ERROR_CODES).map(([code, e]) => [code, e.message])),
	],
];

/** @param {Record<string, string>} codes */
function table(codes) {
	const rows = Object.entries(codes)
		.toSorted(([a], [b]) => a.localeCompare(b))
		.map(([code, cause]) => `| \`${code}\` | ${cause} |`);
	return ["| Code | Cause |", "| --- | --- |", ...rows].join("\n");
}

function render() {
	const header = [
		"# Error codes",
		"",
		"Every code the core raises and what causes it. The message a code carries names the value",
		"at fault. Generated from `packages/core/src/error/codes.ts` by",
		"`scripts/generate-errors-doc.mjs`; do not edit.",
		"",
	].join("\n");
	const sections = SECTIONS.map(
		([title, about, codes]) => `## ${title}\n\n${about}\n\n${table(codes)}\n`,
	);
	return `${header}\n${sections.join("\n")}`;
}

const text = render();
if (process.argv.includes("--check")) {
	if (readFileSync(OUT, "utf8") !== text) {
		console.error(`${OUT} is out of date. Run: node scripts/generate-errors-doc.mjs`);
		process.exit(1);
	}
	console.log(`${OUT} is up to date.`);
} else {
	writeFileSync(OUT, text);
	console.log(`Wrote ${OUT}.`);
}
