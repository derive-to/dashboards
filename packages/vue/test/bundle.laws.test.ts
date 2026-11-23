// @vitest-environment node
import { build } from "esbuild";
import { describe, expect, it } from "vitest";

// Law: a Vue app that imports this package loads no React with its page. The entry and all it
// imports statically hold the Vue components, the island and the client, which are plain
// TypeScript; React, React DOM, the dashboards' components and the charts are in chunks that
// load when the first dashboard is shown. Read from esbuild's metafile, by the modules that
// put bytes in each chunk, from the workspace's own source.

const SOURCE = new URL("../src/index.ts", import.meta.url).pathname;

/** The modules that load with the page, and the ones that load later, as paths. */
async function chunks(): Promise<{ first: string[]; later: string[] }> {
	const result = await build({
		stdin: { contents: `export * from ${JSON.stringify(SOURCE)};`, resolveDir: "." },
		bundle: true,
		splitting: true,
		write: false,
		format: "esm",
		platform: "browser",
		conditions: ["dev-source"],
		external: ["vue"],
		define: { "process.env.NODE_ENV": '"production"' },
		metafile: true,
		logLevel: "silent",
		outdir: "out",
	});
	const outputs = result.metafile.outputs;
	// The entry and the chunks it imports statically load with the page; dynamic imports wait.
	const loaded = new Set(["out/stdin.js"]);
	for (const key of loaded)
		for (const i of outputs[key]?.imports ?? [])
			if (i.kind === "import-statement" && i.path in outputs) loaded.add(i.path);
	const modules = (keys: string[]) =>
		keys.flatMap((key) =>
			Object.entries(outputs[key]?.inputs ?? {}).flatMap(([path, { bytesInOutput }]) =>
				bytesInOutput > 0 ? [path] : [],
			),
		);
	const all = Object.keys(outputs);
	return { first: modules([...loaded]), later: modules(all.filter((key) => !loaded.has(key))) };
}

/** A module of React's own, or of a library only the React side uses. */
const REACT =
	/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?(?:react|react-dom|scheduler|swr)\//u;
/** A component: every file that draws with React is a `.tsx`. */
const COMPONENT = /\.tsx$/u;
/** The charts, which only a drawn dashboard needs (esbuild names a module from this package's folder). */
const CHARTS = /(?:^|\/)charts(?:-react)?\/src\//u;

describe("what a Vue app loads with its page", () => {
	it("is the Vue components and the client: no React, no component, no chart", async () => {
		const { first } = await chunks();
		expect(first.filter((path) => REACT.test(path))).toEqual([]);
		expect(first.filter((path) => COMPONENT.test(path))).toEqual([]);
		expect(first.filter((path) => CHARTS.test(path))).toEqual([]);
		// The client is there whole, to call before any dashboard is shown.
		expect(first.some((path) => path.endsWith("/react/src/client.ts"))).toBe(true);
	});

	it("leaves React, the dashboards and the charts for when a dashboard is shown", async () => {
		const { later } = await chunks();
		expect(later.some((path) => /node_modules\/.*\/react-dom\//u.test(path))).toBe(true);
		expect(later.some((path) => path.endsWith("/react/src/Dashboard.tsx"))).toBe(true);
		expect(later.some((path) => CHARTS.test(path))).toBe(true);
	});
});
