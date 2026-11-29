// @vitest-environment node
import { build } from "esbuild";
import { describe, expect, it } from "vitest";

// Law: a tile brings only its own kind into a browser bundle. Each tile, imported alone by
// name, holds its own kind's planner and the charts it draws (by category every time kind
// draws bars; a funnel over time draws columns), never another kind's planner or chart, never
// d3-color, d3-interpolate, Temporal or big.js, never the React kit's catalog of words (a tile
// writes a cell with the few words a cell takes; the provider fills the rest). What reaches the bundle is read from esbuild's metafile, by the bytes each module puts in it, from
// the workspace's own source.

const SOURCE = new URL("../src/index.ts", import.meta.url).pathname;
const PEERS = ["react", "react-dom", "react/jsx-runtime"];

/** Of a tile, the charts' kinds it may draw (by their modules' family) and its own planners. */
type Own = { charts: readonly string[]; plans: readonly string[] };

const TILES: Record<string, Own> = {
	LineTile: { charts: ["line", "time", "value", "bars", "row"], plans: ["line"] },
	BarTile: { charts: ["columns", "time", "value", "bars", "row"], plans: ["bar"] },
	AreaTile: {
		charts: ["area", "line", "columns", "time", "value", "bars", "row"],
		plans: ["area"],
	},
	// Each panel a line, or columns when the widget asks (`display.columns`).
	MultiplesTile: {
		charts: ["multiples", "columns", "time", "value", "bars", "row"],
		plans: ["multiples"],
	},
	HeatmapTile: { charts: ["grid", "columns", "row"], plans: ["heatmap", "grid"] },
	FunnelTile: {
		charts: ["funnel", "columns", "time", "value", "bars", "row"],
		plans: ["funnel"],
	},
	// Its course, or the ring of its target in the course's place.
	NumberTile: { charts: ["course", "columns", "time", "progress"], plans: ["number"] },
	// A parts bar; over time, columns; with no field to group by, bars.
	PartsTile: {
		charts: ["parts", "columns", "time", "value", "bars", "row"],
		plans: ["parts", "whole"],
	},
	// A density chart; over time, columns; any other shape, bars.
	DensityTile: {
		charts: ["density", "columns", "time", "value", "bars", "row"],
		plans: ["density", "spread"],
	},
	// A scatter (its panels stand in the small multiples' grid); over time, columns; else bars.
	ScatterTile: {
		charts: ["scatter", "multiples", "columns", "time", "value", "bars", "row"],
		plans: ["scatter", "points"],
	},
	// A slope chart; over time, columns; any other shape, bars.
	SlopeTile: {
		charts: ["slope", "dumbbell", "columns", "time", "value", "bars", "row"],
		plans: ["slope", "pairs"],
	},
	// An interval chart; over time, columns; any other shape, bars.
	IntervalTile: {
		charts: ["interval", "columns", "time", "value", "bars", "row"],
		plans: ["interval", "spans"],
	},
	// A calendar of days (its key and shading are the heatmap's); over time, lines; with no time axis, bars.
	CalendarTile: {
		charts: ["calendar", "grid", "line", "time", "value", "bars", "row"],
		plans: ["calendar", "days"],
	},
	// A chord diagram (its pieces and ribbons are the rings'); over time, columns; any other shape, bars.
	ChordTile: {
		charts: ["chord", "ring", "columns", "time", "value", "bars", "row"],
		plans: ["chord", "links"],
	},
	// A loom (its pieces and ribbons are the rings'); over time, columns; any other shape, bars.
	LoomTile: {
		charts: ["loom", "ring", "columns", "time", "value", "bars", "row"],
		plans: ["loom", "links"],
	},
};

/** The modules that put bytes in a bundle of one export, as paths. */
async function bundled(name: string): Promise<string[]> {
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
	return Object.entries(output?.inputs ?? {}).flatMap(([path, { bytesInOutput }]) =>
		bytesInOutput > 0 ? [path] : [],
	);
}

/** A charts kind module's family: `charts/src/kinds/time-plan.ts` is of `time`. */
const chartOf = (path: string) => /charts\/src\/kinds\/([a-z]+)[-.]/u.exec(path)?.[1];

/** A tile planner's kind: `src/kinds/line.tsx` is `line`, `src/plan-grid.ts` is `grid`. */
const planOf = (path: string) =>
	/charts-react\/src\/(?:kinds\/([a-z]+)\.tsx|plan-(grid|funnel|whole|days|pairs|spans|spread|points|links)\.ts)/u
		.exec(path)
		?.slice(1)
		.find(Boolean);

/** The names a reading finds among some paths, each once. */
const found = (paths: readonly string[], read: (path: string) => string | undefined) =>
	new Set(paths.flatMap((p) => read(p) ?? []));

describe("law: each tile bundles only its own kind", () => {
	it.each(Object.entries(TILES))("%s", async (tile, own) => {
		const paths = (await bundled(tile)).map((p) => new URL(p, `file://${process.cwd()}/`).pathname);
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
	});
});
