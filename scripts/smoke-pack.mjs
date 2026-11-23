// Packs derive-dashboards as npm would publish it, installs the tarball into an empty project
// with its peers, and imports every subpath the package exports, so the assembled package (its
// rewritten `derive-dashboards/*` imports, its dependencies, its bin) is proven, not just core.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const pkgDir = join(root, "packages/derive-dashboards");
const dir = mkdtempSync(join(tmpdir(), "dd-pack-"));
/**
 * A package manifest's exports, by subpath.
 * @param {unknown} manifest
 * @returns {Record<string, unknown>}
 */
function exportsOf(manifest) {
	if (typeof manifest !== "object" || manifest === null || !("exports" in manifest))
		throw new Error("The package manifest has no exports.");
	const { exports } = manifest;
	if (typeof exports !== "object" || exports === null)
		throw new Error("The package manifest's exports are not an object.");
	return Object.fromEntries(Object.entries(exports));
}

/** @param {string} cmd @param {string[]} args @param {string} cwd */
const run = (cmd, args, cwd) =>
	execFileSync(cmd, args, { cwd, stdio: ["ignore", "pipe", "inherit"] });

run("pnpm", ["pack", "--pack-destination", dir], pkgDir);
const tarball = readdirSync(dir).find((f) => f.endsWith(".tgz"));
if (tarball === undefined) throw new Error("pnpm pack wrote no tarball");
writeFileSync(
	join(dir, "package.json"),
	JSON.stringify({ name: "smoke", private: true, type: "module" }),
);
run(
	"npm",
	[
		"install",
		"--no-audit",
		"--no-fund",
		`./${tarball}`,
		"react@19",
		"react-dom@19",
		"recharts@3",
		"vue@3",
	],
	dir,
);

const exports = exportsOf(
	JSON.parse(readFileSync(join(dir, "node_modules/derive-dashboards/package.json"), "utf8")),
);
// `/testing` needs vitest (an optional peer); stylesheets, the manifest and llms.txt are not modules.
const subpaths = Object.keys(exports).filter(
	(p) => !p.endsWith(".css") && !p.endsWith(".txt") && p !== "./package.json" && p !== "./testing",
);
const SHEETS = [
	"react/theme",
	"react/theme-unlayered",
	"charts-react/chart",
	"charts-react/chart-unlayered",
];
const missing = SHEETS.flatMap((sheet) => [`${sheet}.css`, `${sheet}.css.d.ts`]).filter(
	(file) => !existsSync(join(dir, "node_modules/derive-dashboards/dist", file)),
);
if (missing.length > 0)
	throw new Error(`Stylesheets missing from the package: ${missing.join(", ")}`);
const script = subpaths
	.map((p) => `await import(${JSON.stringify(`derive-dashboards${p.slice(1)}`)});`)
	.join("\n");
writeFileSync(join(dir, "probe.mjs"), `${script}\nconsole.log("ok");\n`);
run("node", ["probe.mjs"], dir);
run("npx", ["derive-dashboards", "--help"], dir);
console.log(`The packed package installs, and imports ${subpaths.length} subpaths and its CLI.`);
