import {
	type Env,
	measure,
	OTHER,
	pairKey,
	type Scene,
	type SceneNode,
	type Value,
} from "../src/index";
import { of, stopsOf } from "./scene";
import { HAIR, LEAST, offScale } from "./scene-data";
import { palette } from "./scene-reads";
import { axisUp } from "./scene-ticks";

// What the laws of a histogram read off a scene, worked out from the scene alone: each bin's
// edges and count (from the pointer's stops, under a measure that writes numbers as they are),
// which bars stand on which bins, what is in colour, and what the summary says. A bar that
// cannot be matched to its bin is a fault, never left out.

/** Each bin's key, edges and count, read back from the stops: a bin of one value has one edge. */
export const binsIn = (scene: Scene) =>
	stopsOf(scene).map((stop) => {
		const [from = "", to = from] = stop.title.split(" to ");
		const count = Number((stop.items[0]?.value ?? "0").replaceAll(",", ""));
		return { key: stop.key, from: Number(from), to: Number(to), count };
	});

/** How many bins the summary's opening says were drawn: none when it names no bins. */
export const binsSaid = (summary: string) =>
	Number((/, (?<count>[\d,]+) bins?\./u.exec(summary)?.groups?.count ?? "0").replaceAll(",", ""));

/** The values given that are numbers to draw: not missing, and finite. */
export const finiteIn = (given: readonly Value[]) =>
	given.flatMap((v) => (v !== null && Number.isFinite(v) ? [v] : []));

type Edges = { from: number; to: number };
/** Whether a value falls in a bin: from its lower edge up to its upper, which only the last holds. */
export const holds = (bin: Edges, value: number, last: boolean) =>
	bin.from <= value && (value < bin.to || (last && value === bin.to));

/**
 * Whether a bin overlaps a range, stated here apart from the chart: they share more than an edge,
 * or one is a single value inside the other (the last bin holds its upper edge).
 */
function overlapsRange(bin: Edges, range: readonly [number, number], last: boolean) {
	const low = Math.min(...range);
	const high = Math.max(...range);
	if (low === high) return holds(bin, low, last);
	if (bin.from === bin.to) return low <= bin.from && bin.from <= high;
	return bin.from < high && bin.to > low;
}

/** Whether a range asked for is one: both its ends are finite. Any other is no range at all. */
const isRange = (range: readonly [number, number]) => range.every((end) => Number.isFinite(end));

/**
 * The bars drawn in colour, by key, and the stops of the bins with values that should be: a bar
 * and the stop for its bin carry one key. A range that is none keeps every bar in colour. The
 * colour is the palette's at the chart's slot (the first when none is given); the rest are grey.
 */
export function colouring(scene: Scene, range: readonly [number, number], slot = 0) {
	const bins = binsIn(scene);
	const bars = of(scene, "bar", "rect");
	const got = bars.filter((b) => b.fill === palette(slot)).map((b) => b.key);
	const grey = bars.filter((b) => b.fill === OTHER).length;
	const want = bins.flatMap((b, i) =>
		b.count > 0 && (!isRange(range) || overlapsRange(b, range, i === bins.length - 1))
			? [b.key]
			: [],
	);
	return { got, want, grey: grey + got.length === bars.length };
}

/** What the summary should say of a range: the edges of the bins it overlaps, and their share. */
function rangeWants(scene: Scene, range: readonly [number, number]) {
	const bins = binsIn(scene);
	const taken = bins.filter((b, i) => overlapsRange(b, range, i === bins.length - 1));
	const total = bins.reduce((sum, b) => sum + b.count, 0);
	const first = taken[0];
	const last = taken.at(-1);
	if (first === undefined || last === undefined) return { edges: "", share: 0 };
	const share = taken.reduce((sum, b) => sum + b.count, 0) / total;
	return { edges: `${String(first.from)} to ${String(last.to)}`, share };
}

/** What the summary says of a range: the edges it names, and the share read back as a number. */
function rangeSaid(summary: string) {
	const found = /Highlighted: (?<edges>.+?), (?:(?<percent>[\d.,]+)% of values|no values)\./u.exec(
		summary,
	);
	const said = found?.groups ?? {};
	const edges = said.edges ?? "";
	const percent = said.percent ?? "0";
	// "no values" names the range asked for, not the bins': only the share is read then.
	return {
		edges,
		share: Number(percent.replaceAll(",", "")) / 100,
		none: said.percent === undefined,
	};
}

/**
 * Whether the summary says the range's edges and its share, to the tenth of a percent it is
 * written to; and nothing of a range that is none.
 */
export function saysRange(summary: string, scene: Scene, range: readonly [number, number]) {
	if (!isRange(range)) return !summary.includes("Highlighted");
	const want = rangeWants(scene, range);
	const said = rangeSaid(summary);
	const edges = said.none ? want.edges === "" : said.edges === want.edges;
	return edges && Math.abs(said.share - want.share) <= 0.0005 + 1e-12;
}

/** Texts that read the same as another in the list. */
export const repeats = (texts: readonly string[]) => texts.filter((t, i) => texts.indexOf(t) !== i);

/** The names under the bars: the texts hung under the plot. */
export const namesUnder = (scene: Scene) =>
	of(scene, "tick", "text")
		.filter((n) => n.baseline === "hanging")
		.map((n) => n.text);

/** The names under the bars and the pointer's titles that read as none of some texts. */
export const unwritten = (scene: Scene, said: readonly string[]) =>
	[...namesUnder(scene), ...stopsOf(scene).map((stop) => stop.title)].filter(
		(text) => !said.includes(text),
	);

/**
 * The name under the bars when it is one alone under bins of a run of values: what an axis
 * never writes, since one number cannot say which edge it stands on nor how far a bin runs.
 * A histogram of one value (one bin, titled by that value, not from one edge to another) is
 * named by its value alone, and is not one of these.
 */
export function aloneUnder(scene: Scene): string[] {
	const under = namesUnder(scene);
	const stops = stopsOf(scene);
	const oneValue = stops.length === 1 && stops.every((stop) => !stop.title.includes(" to "));
	return under.length === 1 && !oneValue ? under : [];
}

/** A bar as drawn, and a bin as its stop gives it. */
type Bar = Extract<SceneNode, { kind: "rect" }>;
type Read = ReturnType<typeof binsIn>[number];

/** Whether two lengths in pixels are the same, to a hundredth of a pixel. */
const near = (a: number, b: number) => Math.abs(a - b) <= 0.01;

/** Whether some bins are one bin of one value: its edges closer than a scale can divide. */
export const oneValue = (bins: readonly Read[]) => {
	const [only] = bins;
	if (bins.length !== 1 || only === undefined) return false;
	const finest = Number.EPSILON * 1e3 * Math.max(Math.abs(only.from), Math.abs(only.to));
	return only.to - only.from <= Math.max(1e-300, finest);
};

/**
 * A value's place across the plot, from the data: on the one run of values from the first edge
 * to the last, and out to every level a host marked past them.
 */
export function placeAcross(scene: Scene, levels: readonly number[] = []) {
	const bins = binsIn(scene);
	const ends = [bins[0]?.from ?? 0, bins.at(-1)?.to ?? 0, ...levels];
	const low = Math.min(...ends);
	const span = Math.max(...ends) - low;
	return (value: number) => scene.plot.x + ((value - low) / span) * scene.plot.width;
}

/** Where a bin's bar should run across: its edges on the run of values; one value's bin has the plot. */
function runFor(bin: Read, scene: Scene, levels: readonly number[]) {
	const { plot } = scene;
	if (oneValue(binsIn(scene))) return { left: plot.x, right: plot.x + plot.width };
	const at = placeAcross(scene, levels);
	return { left: at(bin.from), right: at(bin.to) };
}

/**
 * What is wrong with a bar on its bin: it stands on the plot's floor, on its bin's middle, as
 * wide as its bin less the hair that parts it from the next, and never narrower than the least
 * a mark is drawn (a bin squeezed thin beside a far level still shows its bar).
 */
function wrongOn(bar: Bar, run: { left: number; right: number }, floor: number) {
	const width = Math.max(LEAST, run.right - run.left - HAIR);
	return [
		near(bar.y + bar.height, floor) ? "" : "off the floor",
		near(bar.x + bar.width / 2, (run.left + run.right) / 2) ? "" : "not on its bin's middle",
		near(bar.width, width) ? "" : "not its bin's width",
	].filter((w) => w !== "");
}

/** How the count axis writes a count, stated here apart from the chart: whole numbers, in the reader's locale. */
const countsIn = (env: Pick<Env, "locale">) =>
	measure("", { whole: true, ...(env.locale === undefined ? {} : { locale: env.locale }) });

/**
 * The bars not standing on their bins. Their heights go through the one checker of marks on one
 * scale: each bar paired by its key with a bin with values, as tall as its count on one scale
 * from zero (a bar of no bin, a bin with no bar or more than one, are failures there), and the
 * counts written up the axis where that scale puts them, as heights above the plot's floor.
 * Special to bins: a bar stands on the plot's floor, its middle is its bin's middle, and it is
 * its bin's width less a hair. `levels` are the levels a host marked: the
 * run the bars stand on reaches each.
 */
export function offBins(
	scene: Scene,
	env: Pick<Env, "locale">,
	levels: readonly number[] = [],
): string[] {
	const all = binsIn(scene);
	const bars = of(scene, "bar", "rect");
	const { plot } = scene;
	const floor = plot.y + plot.height;
	const heights = offScale(
		bars.map((bar) => ({ key: bar.key, at: bar.height })),
		all.filter((b) => b.count > 0).map((b) => ({ key: b.key, value: b.count })),
		// A bar with a count is the least size up at least, so a count of one is never drawn as nothing.
		{ zero: 0, least: LEAST, ...axisUp(scene, floor, countsIn(env)) },
	);
	const one = bars.flatMap((bar) => {
		const bin = all.find((b) => b.key === bar.key);
		return bin === undefined ? [] : [{ bin, bar }];
	});
	return [
		...heights,
		...one.flatMap(({ bin, bar }) =>
			wrongOn(bar, runFor(bin, scene, levels), floor).map((w) => `bar ${bin.key}: ${w}`),
		),
	];
}

/** The keys a bin's stop should have: its two edges as its title writes them, one key of a pair. */
export const unkeyed = (scene: Scene) =>
	binsIn(scene).filter((b) => b.key !== pairKey(String(b.from), String(b.to)));

/** A bin's title that names one value twice: "$100 to $100". */
export const twoAlike = (title: string) => {
	const [from, to] = title.split(" to ");
	return to !== undefined && from === to;
};

/** How many of the chart's bins hold a value: exactly one for every finite value. */
export const homes = (bins: readonly Edges[], value: number) =>
	bins.filter((b, i) => holds(b, value, i === bins.length - 1)).length;
