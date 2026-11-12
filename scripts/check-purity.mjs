// The core package is pure: no I/O, no clock, no randomness, no dependencies, no shared
// mutable state. This check fails the build when a source file breaks that.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = "packages/core/src";

const BANNED = [
	[/\bfrom\s+["'](?!\.)[^"']+["']/, "imports a dependency or a Node module"],
	[/\bimport\s*\(/, "uses a dynamic import"],
	[/\bDate\.now\b|\bnew Date\s*\(/, "reads the clock; take `now` as an argument"],
	[/\bMath\.random\b|\bcrypto\./, "uses randomness; take an id generator as an argument"],
	[/\b(process|globalThis|window|document)\./, "touches the environment"],
	[/\b(fetch|setTimeout|setInterval|queueMicrotask)\s*\(/, "does I/O or scheduling"],
	[/\bconsole\./, "writes to the console"],
	[/^(export\s+)?(let|var)\s/m, "has module-level mutable state"],
	[/\bclass\s+\w+(?!\s+extends\s+Error)\s*\{/, "declares a class that is not an Error"],
];

function files(dir) {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return files(path);
		return path.endsWith(".ts") && !path.endsWith(".test.ts") ? [path] : [];
	});
}

/** Comments and string contents are not code. */
function codeOnly(text) {
	return text
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.replace(/\/\/.*$/gm, "")
		.replace(/`(?:\\.|[^`\\])*`/g, "``")
		.replace(/"(?:\\.|[^"\\])*"(?!\s*;?\s*$)/gm, (s) => (/^"\.{1,2}\//.test(s) ? s : s));
}

const problems = files(ROOT).flatMap((path) => {
	const code = codeOnly(readFileSync(path, "utf8"));
	return BANNED.filter(([pattern]) => pattern.test(code)).map(
		([, why]) => `${relative(".", path)}: ${why}`,
	);
});

if (problems.length > 0) {
	console.error(`Purity check failed:\n${problems.map((p) => `  ${p}`).join("\n")}`);
	process.exit(1);
}
console.log(`Purity check passed: ${files(ROOT).length} core files are pure.`);
