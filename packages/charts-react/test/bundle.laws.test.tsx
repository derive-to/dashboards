// @vitest-environment node
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";

// Law: a tile brings only its own kind into a browser bundle. Each tile, imported alone by
// name, holds its own kind's planner and the charts it draws (by category every time kind
// draws bars; a funnel over time draws columns), never another kind's planner or chart, never
// d3-color, d3-interpolate, Temporal or big.js, never the React kit's catalog of words (a tile
// writes a cell with the few words a cell takes; the provider fills the rest), and no more
// than its gzipped budget. What
// reaches the bundle is read from esbuild's metafile, by the bytes each module puts in it, from
// the workspace's own source.

const SOURCE = new URL("../src/index.ts", import.meta.url).pathname;
const PEERS = ["react", "react-dom", "react/jsx-runtime"];

/** Of a tile, the charts' kinds it may draw (by their modules' family), its own planners, and its most kB gzipped. */
// Each budget holds what a tile needs to say how tall its marks are (a tile as tall as what it
// holds): under half a kB a tile. Small multiples also hold the grid that says how tall a panel
// for every series is, a heat grid its legend and the word over its columns, and every tile the
// number writer's sign for a change, which put the funnel 26 bytes past its half kB.
// Every tile also holds what any chart writes: a change's sign on a tick, the mark that keeps a
// cut right-to-left name's ellipsis on its own side, and a table for a screen reader headed as
// the picture is. That put the area 9 bytes past its budget; a heat grid also names every
// column on a phone, frames its legend's ramp and reads its cells' own words for its summary.
type Own = { charts: readonly string[]; plans: readonly string[]; kB: number };

const TILES: Record<string, Own> = {
	LineTile: { charts: ["line", "time", "value", "bars", "row"], plans: ["line"], kB: 39 },
	BarTile: { charts: ["columns", "time", "value", "bars", "row"], plans: ["bar"], kB: 37.5 },
	AreaTile: {
		charts: ["area", "line", "columns", "time", "value", "bars", "row"],
		plans: ["area"],
		kB: 43.5,
	},
	MultiplesTile: {
		charts: ["multiples", "time", "value", "bars", "row"],
		plans: ["multiples"],
		kB: 38,
	},
	HeatmapTile: { charts: ["grid", "columns", "row"], plans: ["heatmap", "grid"], kB: 26.5 },
	FunnelTile: {
		charts: ["funnel", "columns", "time", "value", "bars", "row"],
		plans: ["funnel"],
		kB: 39,
	},
	// The dashboards' own number is in it, with how a change is written as it is (32.43 kB).
	NumberTile: { charts: ["course", "columns", "time"], plans: ["number"], kB: 33 },
};

/** The modules that put bytes in a bundle of one export, as paths, and its kB gzipped. */
async function bundled(name: string): Promise<{ paths: string[]; kB: number }> {
	const result = await build({
		stdin: { contents: `export { ${name} } from ${JSON.stringify(SOURCE)};`, resolveDir: "." },
		bundle: true,
		write: false,
		minify: true,
		format: "esm",
		platform: "browser",
		conditions: ["dev-source"],
		external: PEERS,
		metafile: true,
		logLevel: "silent",
	});
	const [output] = Object.values(result.metafile.outputs);
	const paths = Object.entries(output?.inputs ?? {}).flatMap(([path, { bytesInOutput }]) =>
		bytesInOutput > 0 ? [path] : [],
	);
	const [file] = result.outputFiles;
	return { paths, kB: file === undefined ? 0 : gzipSync(file.contents).length / 1000 };
}

/** A charts kind module's family: `charts/src/kinds/time-plan.ts` is of `time`. */
const chartOf = (path: string) => /charts\/src\/kinds\/([a-z]+)[-.]/u.exec(path)?.[1];

/** A tile planner's kind: `src/kinds/line.tsx` is `line`, `src/plan-grid.ts` is `grid`. */
const planOf = (path: string) =>
	/charts-react\/src\/(?:kinds\/([a-z]+)\.tsx|plan-(grid|funnel)\.ts)/u
		.exec(path)
		?.slice(1)
		.find(Boolean);

/** The names a reading finds among some paths, each once. */
const found = (paths: readonly string[], read: (path: string) => string | undefined) =>
	new Set(paths.flatMap((p) => read(p) ?? []));

describe("law: each tile bundles only its own kind", () => {
	it.each(Object.entries(TILES))("%s", async (tile, own) => {
		const made = await bundled(tile);
		const paths = made.paths.map((p) => new URL(p, `file://${process.cwd()}/`).pathname);
		const charts = found(paths, chartOf);
		const plans = found(paths, planOf);
		expect([...charts].filter((kind) => !own.charts.includes(kind))).toEqual([]);
		expect([...plans].filter((kind) => !own.plans.includes(kind))).toEqual([]);
		expect(
			paths.filter((p) => /d3-(color|interpolate)|temporal-polyfill|big\.js/u.test(p)),
		).toEqual([]);
		expect(
			paths.filter((p) =>
				/react\/src\/(english|review-words|drill\/words|builder\/words)/u.test(p),
			),
		).toEqual([]);
		expect(made.kB).toBeLessThanOrEqual(own.kB);
	});
});
