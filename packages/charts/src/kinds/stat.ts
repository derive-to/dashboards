import { cleanTable } from "../data/clean";
import { least, most } from "../data/range";
import type { Env, Measure, TimeTable } from "../data/types";
import { timeStops } from "../hover";
import { seriesLine } from "../marks/series-line";
import { bucketTitle, partsOf } from "../scale/calendar";
import { running, starting, timeScale } from "../scale/time";
import type { Box, Paint, Scene, SceneNode, TextRun } from "../scene/types";
import { fitText } from "../text/measure";
import { BAD, GOOD, INK, MUTED, paintsOf, TYPE } from "../theme";

// One number, what it is read against, and its course: the tile at the top of a dashboard. The
// change is green or red by what is good for the measure (a fall in churn is green), and is
// said with an arrow as well, so colour is never the only sign.

export type StatOptions = {
	label: string;
	measure: Measure;
	/** The number the tile is about. */
	value: number;
	/** What it is read against, and what that is: "vs last month". */
	before?: number;
	beforeLabel?: string;
};

const BIG = 30;
const LABEL_LINE = 18;
const BIG_LINE = 38;
const CHANGE_LINE = 20;

/** The change from `before`, as an arrow and a percent, coloured by whether it is good. */
function changeRuns(options: StatOptions, locale?: string): TextRun[] {
	const { value, before, measure } = options;
	if (before === undefined || before === 0) return [];
	const change = (value - before) / Math.abs(before);
	const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
	const flat = Math.abs(change) < 0.0005;
	const up = change > 0;
	const good = measure.better === undefined || flat ? undefined : up === (measure.better === "up");
	const fill: Paint = good === undefined ? INK : good ? GOOD : BAD;
	const arrow = flat ? "→" : up ? "↑" : "↓";
	return [
		{ text: `${arrow} ${percent.format(Math.abs(change))}`, fill, weight: 600 },
		...(options.beforeLabel === undefined
			? []
			: [{ text: ` ${options.beforeLabel}`, fill: MUTED }]),
	];
}

/** The label, the number and its change, from the top. */
function words(options: StatOptions, env: Env): { nodes: SceneNode[]; height: number } {
	const runs = changeRuns(options, env.locale);
	const label: SceneNode = {
		kind: "text",
		part: "label",
		x: 0,
		y: 1,
		text: fitText(options.label, env.width, { size: TYPE.subtitle }, env.measure),
		size: TYPE.subtitle,
		fill: MUTED,
		baseline: "hanging",
	};
	const text = options.measure.text(options.value);
	// A number too long for the tile is set smaller, never cut: a cut number is a wrong number.
	const wide = env.measure(text, { size: BIG, weight: 650 });
	const number: SceneNode = {
		kind: "text",
		part: "value",
		x: 0,
		y: LABEL_LINE + 5,
		text,
		size: wide <= env.width ? BIG : Math.max(12, Math.floor((BIG * env.width) / wide)),
		weight: 650,
		fill: INK,
		baseline: "hanging",
	};
	const change: SceneNode[] =
		runs.length === 0
			? []
			: [
					{
						kind: "text",
						part: "change",
						x: 0,
						y: LABEL_LINE + BIG_LINE + 4,
						text: runs.map((run) => run.text).join(""),
						runs,
						size: TYPE.label,
						fill: INK,
						baseline: "hanging",
					},
				];
	const height = LABEL_LINE + BIG_LINE + (runs.length === 0 ? 0 : CHANGE_LINE) + 10;
	return { nodes: [label, number, ...change], height };
}

/**
 * The series over its whole periods. A tile has no room to say that a point is unfinished, so
 * a period still running, or one the data starts part of the way into, is left out of its course.
 */
function settled(table: TimeTable | undefined): TimeTable | undefined {
	if (table === undefined) return undefined;
	const { buckets } = table.x;
	const from = starting(buckets[0]) ? 1 : 0;
	const to = buckets.length - (buckets.length > from && running(buckets.at(-1)) ? 1 : 0);
	if (from === 0 && to === buckets.length) return table;
	return {
		x: { ...table.x, buckets: buckets.slice(from, to) },
		series: table.series.map((s) => ({ ...s, values: s.values.slice(from, to) })),
	};
}

/** The course under the number: one line with a wash, filling its box. */
function course(table: TimeTable, plot: Box, env: Env): Pick<Scene, "nodes" | "hover"> {
	// A tile's course is one line: the comparison period is said in the change above it.
	const [series] = table.series.map(({ previous: _previous, ...one }) => one);
	const values = series === undefined ? [] : series.values.filter((v) => v !== null);
	if (series === undefined || values.length === 0) return { nodes: [] };
	const low = least(values);
	const span = most(values) - low || 1;
	// A tile shows shape, not size, so its axis does not start at zero.
	const place = (value: number) => plot.y + 4 + (1 - (value - low) / span) * (plot.height - 8);
	// Room either side for the dot at the line's end.
	const time = timeScale(table.x, { from: plot.x + 4, to: plot.x + plot.width - 5 }, false);
	const [color = INK] = paintsOf([series]);
	const parts = partsOf(table.x);
	const titles = table.x.buckets.map((bucket, i) => {
		const own = parts[i];
		return own === undefined
			? bucket.label
			: bucketTitle(bucket, { parts: own, grain: table.x.grain }, env.locale);
	});
	const at = { buckets: table.x.buckets, center: time.center, place };
	return {
		nodes: seriesLine(series, at, { color, curve: "straight", washTo: plot.y + plot.height }),
		hover: {
			snap: "x",
			stops: timeStops({ x: table.x, series: [series] }, env, {
				plot,
				center: time.center,
				titles,
				paints: [color],
				y: (s, i) => {
					const value = s.values[i] ?? null;
					return value === null ? undefined : place(value);
				},
			}),
		},
	};
}

/** A stat tile: a number, its change, and (given a series) its course underneath. */
export function statTile(given: TimeTable | undefined, options: StatOptions, env: Env): Scene {
	const table = settled(given === undefined ? undefined : cleanTable(given));
	const head = words(options, env);
	const plot: Box = {
		x: 0,
		y: head.height,
		width: env.width,
		height: Math.max(1, env.height - head.height - 4),
	};
	const drawn = table === undefined || plot.height < 24 ? { nodes: [] } : course(table, plot, env);
	return {
		width: env.width,
		height: env.height,
		plot,
		summary: `${options.label}: ${options.measure.text(options.value)}.`,
		nodes: [...head.nodes, ...drawn.nodes],
		...(drawn.hover === undefined ? {} : { hover: drawn.hover }),
	};
}
