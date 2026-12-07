// @vitest-environment node
import { build, type Metafile } from "esbuild";
import { describe, expect, it } from "vitest";

// Law: a reader does not download the tabs' editor, nor Explore. A bundle of the dashboard, split as a
// bundler splits it, reaches the modules that add, rename, move and remove tabs only through
// an `import()`: they are in none of the chunks the page loads first. Read from esbuild's
// metafile, from the workspace's own source.

const SOURCE = new URL("../src/index.ts", import.meta.url).pathname;
const PEERS = ["react", "react-dom", "react/jsx-runtime"];
const ENTRY = `export { Dashboard, DashboardsProvider } from ${JSON.stringify(SOURCE)};`;

type Outputs = Metafile["outputs"];

/**
 * The chunks a page loads before anything is opened: the page's own entry (each `import()` is an
 * entry point too, so it is found by name) and what it imports outright.
 */
function loadedFirst(outputs: Outputs): string[] {
	const entry = Object.keys(outputs).find((name) => outputs[name]?.entryPoint === "<stdin>");
	const seen = new Set<string>();
	const visit = (name: string | undefined) => {
		if (name === undefined || seen.has(name)) return;
		seen.add(name);
		const imports = outputs[name]?.imports ?? [];
		for (const { path } of imports.filter((i) => i.kind === "import-statement")) visit(path);
	};
	visit(entry);
	return [...seen];
}

/** The source modules that put bytes in some chunks, as whole paths. */
const sourcesOf = (outputs: Outputs, chunks: readonly string[]) =>
	chunks.flatMap((name) =>
		Object.entries(outputs[name]?.inputs ?? {}).flatMap(([path, { bytesInOutput }]) =>
			bytesInOutput > 0 ? [new URL(path, `file://${process.cwd()}/`).pathname] : [],
		),
	);

/** The bundle of the dashboard as a reader's page has it, split as a bundler splits it. */
const bundled = async () =>
	(
		await build({
			stdin: { contents: ENTRY, resolveDir: "." },
			bundle: true,
			splitting: true,
			outdir: "out",
			write: false,
			minify: true,
			format: "esm",
			platform: "browser",
			conditions: ["dev-source"],
			external: PEERS,
			metafile: true,
			logLevel: "silent",
		})
	).metafile.outputs;

describe("law: what a reader's page loads first", () => {
	it("holds the tabs as a reader sees them, and not their editor", async () => {
		const outputs = await bundled();
		const first = sourcesOf(outputs, loadedFirst(outputs));
		expect(first.filter((path) => path.endsWith("react/src/TabStrip.tsx"))).toHaveLength(1);
		expect(first.filter((path) => /react\/src\/tabs\/(?!keys\.ts$)/u.test(path))).toEqual([]);
		const all = sourcesOf(outputs, Object.keys(outputs));
		expect(all.filter((path) => path.endsWith("react/src/tabs/EditTabs.tsx"))).toHaveLength(1);
	});

	it("holds a tile's Explore and none of Explore itself: its page and panels come on a press", async () => {
		const outputs = await bundled();
		const first = sourcesOf(outputs, loadedFirst(outputs));
		expect(first.filter((path) => path.endsWith("react/src/explore-action.tsx"))).toHaveLength(1);
		// Its words are the provider's, so a host's own words reach it; nothing else of it.
		expect(
			first.filter((path) => /packages\/react\/src\/explore\/(?!words\.ts$)/u.test(path)),
		).toEqual([]);
		const all = sourcesOf(outputs, Object.keys(outputs));
		expect(all.filter((path) => path.endsWith("react/src/explore/Explore.tsx"))).toHaveLength(1);
	});
});
