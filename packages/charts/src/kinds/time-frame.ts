import type { Env } from "../data/types";
import { wordsOf } from "../data/words";
import { roomy } from "../layout/frame";
import { type EndLabel, endLabels, endRoom } from "../marks/end-labels";
import { cappedLegend, firstLegend, type Legend, underHeader } from "../marks/legend";
import { MORE_ROOM } from "../marks/more";
import type { SceneNode } from "../scene/types";
import { paintAt, repeatsOf } from "../theme";
import { awayFromEnds, fitted, namedOf, type Painted, type TimePlan } from "./time-plan";
import { END_ROOM, type TimePlot, timePlot } from "./time-plot";
import { lastSaid } from "./time-stops";

// A plan over time put in its frame: the room its names take is measured (a legend above the
// plot, or labels to the right of the marks' ends), and the plot gets what is left. A plot left
// too small has no frame at all, and the chart is its header alone: only one series, which
// needs no name, gives its legend up to keep its plot.

/**
 * The name beside each named series' end: the series (when there are several) and its last
 * value, "so far" after a value whose period is still running, as a pointer and the summary
 * say it. `across` is where a bucket's marks stand, for a kind whose marks end at their last
 * value (lines): a series that stops before the last bucket says how far across it ends.
 */
function labelsOf(
	plan: TimePlan,
	env: Env,
	at: { painted?: Painted; across?: (bucket: number) => number } = {},
): EndLabel[] {
	const { painted, across } = at;
	const several = plan.table.series.length > 1;
	const words = wordsOf(env);
	return namedOf(plan).flatMap((i): EndLabel[] => {
		const series = plan.table.series[i];
		if (series === undefined) return [];
		const { last, value } = lastSaid(series, plan.table.x.buckets, words);
		const y = painted === undefined ? 0 : painted.labelY(i);
		if (value === undefined || y === undefined) return [];
		const name = several ? { name: series.label } : {};
		const x = across === undefined ? {} : { x: across(last) };
		return [{ key: series.key, value, color: paintAt(plan.paints, i), y, ...name, ...x }];
	});
}

/**
 * The legend over the plot, when that is how the series are named: by their names alone. A
 * value written after a name ("Billing 3 so far") read as part of it; the running period says
 * so at its own mark, in the pointer and in the summary.
 */
function legendOf(plan: TimePlan, env: Env, rows: number): Legend | undefined {
	if (plan.naming !== "legend") return undefined;
	// A stack is named from its top down, as it reads.
	const named = plan.stacked === true ? namedOf(plan).toReversed() : namedOf(plan);
	// As the marks decide it, in the series' order: a stack's legend is read from the top down,
	// and one that names the largest is in theirs.
	const repeats = repeatsOf(plan.table.series.map((_one, i) => paintAt(plan.paints, i)));
	const items = named.flatMap((i) => {
		const series = plan.table.series[i];
		if (series === undefined) return [];
		return [
			{
				key: series.key,
				label: series.label,
				color: paintAt(plan.paints, i),
				repeats: repeats[i] === true,
				...(plan.swatch === undefined ? {} : { shape: plan.swatch }),
				total: totalOf(series.values),
			},
		];
	});
	const at = { ...underHeader(plan.header, env), rows, env };
	const all = cappedLegend(items, at);
	if (all === undefined || all.named === items.length) return all;
	// Not all fit: the largest are named, and the smallest are counted in "N more".
	return cappedLegend(
		items.toSorted((a, b) => b.total - a.total),
		at,
	);
}

/** A series' size, to rank it in a legend that names only some: its values added up. */
const totalOf = (values: readonly unknown[]) =>
	values.reduce<number>(
		(sum, v) => (typeof v === "number" && Number.isFinite(v) ? sum + Math.abs(v) : sum),
		0,
	);

/**
 * The most of the width the names at the marks' ends take. Names that do not fit whole in it
 * go to a legend: a cut name reads as another series, and room given to it starves the plot.
 */
const ENDS = 0.3;

/** The plan with its series named in a legend where their names would not fit whole at their ends. */
function wholeAtEnds(plan: TimePlan, env: Env): TimePlan {
	if (plan.naming !== "end") return plan;
	const most = env.width * ENDS;
	const room = endRoom(labelsOf(plan, env), {
		measure: env.measure,
		most: Number.POSITIVE_INFINITY,
	});
	return room <= most ? plan : { ...plan, naming: awayFromEnds(plan.table.series.length) };
}

/** The plot's frame, with room above for a legend, to the right for names, and under it for what was left out. */
function frameOf(plan: TimePlan, env: Env, room: { top: number; right: number }): TimePlot {
	const references = plan.notes.references ?? [];
	return timePlot(plan.table, env, {
		header: plan.header,
		values: [...plan.values, ...references.map((r) => r.value)],
		zero: plan.zero,
		bands: plan.bands,
		...(plan.gutter === undefined ? {} : { gutter: plan.gutter }),
		...room,
		...((plan.left?.length ?? 0) > 0 ? { bottom: MORE_ROOM } : {}),
	});
}

export type Framed = {
	plan: TimePlan;
	frame: TimePlot;
	legend: Legend | undefined;
	right: number;
};

/** The plan framed: the room its names take measured, and the plot put in what is left. */
function framed(plan: TimePlan, env: Env, rows: number): Framed {
	const legend = legendOf(plan, env, rows);
	const right =
		plan.naming === "end"
			? endRoom(labelsOf(plan, env), { measure: env.measure, most: env.width * ENDS })
			: END_ROOM;
	// A kind's own key (`plan.above`) stands under the legend, right over the plot.
	const top = (legend === undefined ? 0 : legend.height) + (plan.above ?? 0);
	const frame = frameOf(plan, env, { top, right });
	return { plan, frame, legend, right };
}

/** Whether a frame holds its plan: its plot has room, and a legend the plan needs has been placed. */
const holds = (tried: Framed) =>
	roomy(tried.frame.plot) && (tried.plan.naming !== "legend" || tried.legend !== undefined);

/**
 * The frame the chart is drawn in; nothing when it has no room, and the chart is its header
 * alone. A legend gives up a row before the plot gives up its room. Several series with no
 * room for any legend are not drawn: their colours would name nothing. One series needs no
 * name, so it gives its legend up and is drawn.
 */
export function framedOrNone(given: TimePlan, env: Env): Framed | undefined {
	const plan = wholeAtEnds(fitted(given, env), env);
	const found =
		plan.naming === "legend"
			? firstLegend((rows) => framed(plan, env, rows), holds)
			: [framed(plan, env, 0)].find((tried) => holds(tried));
	if (found !== undefined || plan.table.series.length > 1) return found;
	const plain = framed({ ...plan, naming: "none" }, env, 0);
	return holds(plain) ? plain : undefined;
}

/** The names at the marks' ends, when that is how the series are named. */
export function endNames(room: Framed, painted: Painted, env: Env): SceneNode[] {
	if (room.plan.naming !== "end") return [];
	const { plot, time } = room.frame;
	// A line ends at its last value's bucket, at the bucket's middle: short of the plot's edge
	// when it stops before the last bucket, or when there is one bucket.
	const across = room.plan.bands ? undefined : time.center;
	return endLabels(
		labelsOf(room.plan, env, { painted, ...(across === undefined ? {} : { across }) }),
		{
			plot,
			room: room.right,
			measure: env.measure,
		},
	);
}
