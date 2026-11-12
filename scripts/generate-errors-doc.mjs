// Writes docs/errors.md: every error code the core raises, where, and what it says.
//
//   node scripts/generate-errors-doc.mjs           write the file
//   node scripts/generate-errors-doc.mjs --check   fail when the file is out of date
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = "packages/core/src";
const OUT = "docs/errors.md";

/** @param {string} dir @returns {string[]} */
function files(dir) {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return files(path);
		return path.endsWith(".ts") ? [path] : [];
	});
}

const STRING = String.raw`(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|\x60((?:[^\x60\\]|\\.)*)\x60|([a-z]\w*))`;
const PATTERNS = [
	new RegExp(String.raw`new OracleError\(\s*"([A-Z_]+)",\s*${STRING}`, "gu"),
	new RegExp(String.raw`\bissue\(\s*"([A-Z_]+)",[\s\S]*?${STRING}\s*,?\s*\)`, "gu"),
	new RegExp(String.raw`\bwhen\([^;]*?"([A-Z][A-Z_]+)",[\s\S]*?${STRING}\s*,?\s*\)`, "gu"),
	new RegExp(String.raw`^\t([A-Z][A-Z_]+): ${STRING}`, "gmu"),
];

/**
 * A message held in a constant: `const message = "...";` in the same file.
 * @param {string} code
 * @param {string | undefined} name
 */
function named(code, name) {
	const quoted = new RegExp(String.raw`const ${name ?? "-"} =\s*${STRING}`, "u").exec(code);
	return quoted?.[1] ?? quoted?.[2] ?? quoted?.[3] ?? "";
}

/** @param {string} text */
function plain(text) {
	return text
		.replaceAll(/\$\{[^}]*\}/gu, "…")
		.replaceAll(String.raw`\"`, '"')
		.replaceAll(String.raw`\'`, "'");
}

const SECTIONS = [
	["Model checks", "Returned by `validateModel` and thrown by `defineModel`.", "/model/"],
	["Query refusals", "A query the engine refuses. The oracle refuses the same ones.", "/oracle/"],
	["Runtime errors", "Returned to a client by the request handler.", "/error/"],
];

/** @returns {Map<string, { file: string, messages: Set<string> }>} */
function collect() {
	/** @type {Map<string, { file: string, messages: Set<string> }>} */
	const codes = new Map();
	for (const path of files(SRC)) {
		const code = readFileSync(path, "utf8");
		for (const pattern of PATTERNS) {
			for (const match of code.matchAll(pattern)) {
				const name = match[1] ?? "";
				const entry = codes.get(name) ?? { file: relative(".", path), messages: new Set() };
				entry.messages.add(plain(match[2] ?? match[3] ?? match[4] ?? named(code, match[5])));
				codes.set(name, entry);
			}
		}
	}
	return codes;
}

/** @param {[string, { file: string, messages: Set<string> }][]} rows */
function table(rows) {
	const lines = rows.map(
		([name, { messages }]) => `| \`${name}\` | ${[...messages].join("<br>")} |`,
	);
	return ["| Code | Message |", "| --- | --- |", ...lines].join("\n");
}

function render() {
	const entries = [...collect()].toSorted(([a], [b]) => a.localeCompare(b));
	const sections = SECTIONS.map(([title, about, folder]) => {
		const rows = entries.filter(([, entry]) => entry.file.includes(folder ?? ""));
		return `## ${title}\n\n${about}\n\n${table(rows)}\n`;
	});
	const header = [
		"# Error codes",
		"",
		"Every code the core raises, with the message it carries (… marks a value filled in at",
		"the time). Generated from the source by `scripts/generate-errors-doc.mjs`; do not edit.",
		"",
	].join("\n");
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
