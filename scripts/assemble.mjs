// Assembles the one published package. Core, React, Vue, Recharts, the charts and the CLI are built as
// private workspace packages; this copies each one's dist into derive-dashboards/dist/<part> and rewrites
// their imports of each other to the published subpaths (`derive-dashboards/core`, ...). Each
// subpath resolves to the package's own files, so no code is copied twice and a browser bundle
// of `derive-dashboards/react` reaches core, never the server. (A package importing its own
// subpaths needs `exports`, which node10 resolution lacks; attw is told so, since this package is
// ESM only and every resolution a host uses, node16 and bundler, resolves it.)
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { transform } from "esbuild";

const root = new URL("..", import.meta.url).pathname;
const target = join(root, "packages/derive-dashboards/dist");
const PARTS = ["core", "react", "vue", "recharts", "charts", "charts-react", "cli", "page"];
// The longer name first: `charts-react` is not `charts` with something after it.
const INTERNAL =
	/(["'])@derive-to\/dashboards-(core|react|vue|recharts|charts-react|charts|cli|page)((?:\/[a-z]+)?)\1/gu;
// Subpaths one part reads of another that no host may: each is in the package's `imports`.
const PRIVATE = new Set(["core/internal", "react/client", "react/write"]);
// Where a declaration reads a private subpath's types from instead, when a public entry has
// them too: TypeScript's oldest resolution (`node10`, which `typesVersions` is here for) cannot
// follow `imports`, and would type what the Vue entry re-exports of the client as `any`.
const TYPES_FROM = new Map([
	["react/client", "derive-dashboards/react"],
	["react/write", "derive-dashboards/react"],
]);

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

/**
 * The names of a package manifest's private subpaths (its `imports`).
 * @param {unknown} manifest
 * @returns {string[]}
 */
function importsOf(manifest) {
	if (typeof manifest !== "object" || manifest === null || !("imports" in manifest)) return [];
	const { imports } = manifest;
	return typeof imports === "object" && imports !== null ? Object.keys(imports) : [];
}

/**
 * Every built module and declaration under a folder.
 * @param {string} dir
 */
async function builtFiles(dir) {
	const entries = await readdir(dir, { withFileTypes: true, recursive: true });
	return entries
		.filter((e) => e.isFile() && /\.(?:mjs|d\.mts)$/u.test(e.name))
		.map((e) => join(e.parentPath, e.name));
}

/**
 * Points each internal import at the published subpath. The server's import of core's drill
 * internals and the Vue components' import of the client alone (the React part without its
 * components, so a Vue page loads no React until a dashboard is shown) go to the package's
 * private `#core/internal` and `#react/client` (its `imports`, which no host can reach), so
 * they are no public contract; says whether any internal name is left, and which private
 * subpaths the file reads.
 * @param {string} file
 */
async function rewrite(file) {
	const text = await readFile(file, "utf8");
	const declaration = file.endsWith(".d.mts");
	const next = text.replaceAll(INTERNAL, (_m, q, part, sub) => {
		const path = `${part}${sub}`;
		const types = declaration ? TYPES_FROM.get(path) : undefined;
		if (types !== undefined) return `${q}${types}${q}`;
		return PRIVATE.has(path) ? `${q}#${path}${q}` : `${q}derive-dashboards/${path}${q}`;
	});
	if (next !== text) await writeFile(file, next);
	// Read from the file as it now is, so assembling again over files already rewritten agrees.
	const read = [...PRIVATE]
		.map((path) => `#${path}`)
		.filter((name) => next.includes(`"${name}"`) || next.includes(`'${name}'`));
	return { left: next.includes("@derive-to/dashboards-") ? [file] : [], read };
}

await Promise.all(
	PARTS.map(async (part) => {
		await rm(join(target, part), { recursive: true, force: true });
		await cp(join(root, "packages", part, "dist"), join(target, part), { recursive: true });
	}),
);
/**
 * A stylesheet as the package ships it: as written, and outside its cascade layer for an app
 * whose own reset is unlayered (Tailwind 3's preflight, a bare `button {}` rule), since a
 * layered sheet always loses to those. Each gets a declaration, so a side-effect import of it
 * type-checks under TypeScript's stricter settings.
 * @param {string} source the sheet, from the repository's root
 * @param {string} part the part of the package it ships in
 */
async function sheet(source, part) {
	const name = source.slice(source.lastIndexOf("/") + 1, -".css".length);
	const css = await readFile(join(root, source), "utf8");
	const inner = /@layer derive-dashboards \{\n(?<body>[\s\S]*)\}\s*$/u.exec(css)?.groups?.body;
	if (inner === undefined || inner.includes("@layer derive-dashboards"))
		throw new Error(`${source} no longer wraps its rules in one layer`);
	/** @param {string} text */
	const minify = async (text) =>
		(await transform(text, { loader: "css", minifyWhitespace: true, legalComments: "inline" }))
			.code;
	await writeFile(join(target, part, `${name}.css`), await minify(css));
	await writeFile(join(target, part, `${name}-unlayered.css`), await minify(inner));
	await writeFile(join(target, part, `${name}.css.d.ts`), "export {};\n");
	await writeFile(join(target, part, `${name}-unlayered.css.d.ts`), "export {};\n");
}
await sheet("packages/react/theme.css", "react");
await sheet("packages/charts-react/chart.css", "charts-react");
// What a coding agent reads in node_modules: the docs index and the install skill.
await cp(join(root, "llms.txt"), join(target, "llms.txt"));
await cp(
	join(root, "skills/derive-dashboards/SKILL.md"),
	join(target, "skills/derive-dashboards/SKILL.md"),
);
await cp(join(root, "skills/data-page/SKILL.md"), join(target, "skills/data-page/SKILL.md"));
// The shadcn registry items ship inside the package, so an app installs one with no hosting:
// npx shadcn@latest add ./node_modules/derive-dashboards/dist/registry/filter-bar.json
/** @typedef {{ items: ({ name: string; files: { path: string }[] } & Record<string, unknown>)[] }} Registry */

/**
 * @param {string} file
 * @returns {Promise<Registry>}
 */
async function readRegistry(file) {
	// oxlint-disable-next-line typescript/no-unsafe-return -- the repo's own registry.json
	return JSON.parse(await readFile(file, "utf8"));
}

const registry = await readRegistry(join(root, "registry.json"));
await mkdir(join(target, "registry"), { recursive: true });
await Promise.all(
	registry.items.map(async ({ files, ...item }) => {
		const withContent = await Promise.all(
			files.map(async (file) => ({
				...file,
				content: await readFile(join(root, file.path), "utf8"),
			})),
		);
		const json = {
			$schema: "https://ui.shadcn.com/schema/registry-item.json",
			...item,
			files: withContent,
		};
		await writeFile(
			join(target, "registry", `${item.name}.json`),
			`${JSON.stringify(json, null, 2)}\n`,
		);
	}),
);
// The npm page shows the package's README: the repository's, with its links made absolute.
const readme = await readFile(join(root, "README.md"), "utf8");
await writeFile(
	join(root, "packages/derive-dashboards/README.md"),
	readme.replaceAll(
		/\]\((?!https?:|#)([^)]+)\)/gu,
		"](https://github.com/derive-to/dashboards/blob/main/$1)",
	),
);
const rewritten = await Promise.all((await builtFiles(target)).map((f) => rewrite(f)));
const left = rewritten.flatMap((r) => r.left);
if (left.length > 0) throw new Error(`Internal package names left in:\n${left.join("\n")}`);
// Every part is a published subpath: a part added here without its export fails the build.
/** @type {unknown} */
const manifest = JSON.parse(
	await readFile(join(root, "packages/derive-dashboards/package.json"), "utf8"),
);
const exported = exportsOf(manifest);
const unexported = PARTS.filter((part) => exported[`./${part}`] === undefined);
if (unexported.length > 0)
	throw new Error(`Parts with no export in package.json: ${unexported.join(", ")}`);
// Every private subpath is in the package's `imports`, and every one there is read by a built
// file. The dead-code check cannot say either: the names exist only in what is built here.
const declared = new Set(importsOf(manifest));
const read = new Set(rewritten.flatMap((r) => r.read));
const unwired = [...new Set([...declared, ...read])].filter(
	(name) => !declared.has(name) || !read.has(name),
);
if (unwired.length > 0)
	throw new Error(
		`Private subpaths not both in package.json's imports and read by a built file: ${unwired.join(", ")}`,
	);
console.log(`Assembled derive-dashboards with ${PARTS.join(", ")}.`);
