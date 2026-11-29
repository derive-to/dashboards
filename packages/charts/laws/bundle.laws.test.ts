import { build } from "esbuild";
import { describe, expect, it } from "vitest";

// Law: a chart kind brings only itself into a browser bundle. Each of the eighteen kinds,
// imported alone with the renderer, holds the shared parts (scales, marks, the scene) and the
// kinds it draws with (an area draws lines and columns too), never another kind's own modules,
// and never d3-color or d3-interpolate: every scale here is numbers only (`scale/linear.ts`).
// What reaches the bundle is read from esbuild's metafile, by the bytes each module puts in it.

const SOURCE = new URL("../src/index.ts", import.meta.url).pathname;

/** What each kind may hold of the kinds' own modules, by family: its own and what it draws with. */
const KINDS: Record<string, readonly string[]> = {
	lineChart: ["line", "time", "value"],
	columnChart: ["columns", "time", "value"],
	areaChart: ["area", "line", "columns", "time", "value"],
	// Panels of columns draw the column chart's own marks.
	multiplesChart: ["multiples", "columns", "time", "value"],
	statChart: ["stat", "time", "value"],
	courseChart: ["course", "columns", "time", "value"],
	barChart: ["bars", "row"],
	dumbbellChart: ["dumbbell", "row"],
	funnelChart: ["funnel", "row"],
	waterfallChart: ["waterfall", "row"],
	gridChart: ["grid", "columns", "row"],
	histogramChart: ["histogram", "value"],
	// A scatter in panels stands them in the grid small multiples stand in.
	scatterChart: ["scatter", "multiples"],
	// With no part above zero, a treemap names its rows as a parts chart does.
	treemapChart: ["treemap", "parts"],
	partsChart: ["parts"],
	flowChart: ["flow"],
	swarmChart: ["swarm", "row"],
	stackChart: ["stack", "row"],
	// A slope chart takes a dumbbell's rows, cleaned as a dumbbell cleans them.
	slopeChart: ["slope", "dumbbell", "row"],
	// A calendar shades and keys its days by the heatmap's own shading, ramp and outline.
	calendarChart: ["calendar", "grid"],
	densityChart: ["density"],
	// A chord and a loom share their rings' data, folds, names and stops.
	chordChart: ["chord", "ring"],
	loomChart: ["loom", "ring"],
	progressChart: ["progress"],
};

/** The modules that put bytes in a bundle of some exports, as paths. */
async function bundled(names: string, from: string, external: readonly string[] = []) {
	const result = await build({
		stdin: { contents: `export { ${names} } from ${JSON.stringify(from)};`, resolveDir: "." },
		bundle: true,
		write: false,
		minify: true,
		format: "esm",
		platform: "browser",
		conditions: ["dev-source"],
		external: [...external],
		metafile: true,
		logLevel: "silent",
	});
	const [output] = Object.values(result.metafile.outputs);
	return Object.entries(output?.inputs ?? {}).flatMap(([path, { bytesInOutput }]) =>
		bytesInOutput > 0 ? [path] : [],
	);
}

/** A kind module's family: `kinds/time-plan.ts` is of `time`. */
const familyOf = (path: string) => /\/kinds\/([a-z]+)[-.]/u.exec(path)?.[1];

describe("law: each chart kind bundles only itself", () => {
	it.each(Object.entries(KINDS))("%s", async (kind, own) => {
		const paths = await bundled(`${kind}, renderSvg`, SOURCE);
		const families = new Set(paths.flatMap((p) => familyOf(p) ?? []));
		expect([...families].filter((f) => !own.includes(f))).toEqual([]);
		expect(
			paths.filter((p) => /d3-(color|interpolate)|temporal-polyfill|big\.js/u.test(p)),
		).toEqual([]);
	});
});
