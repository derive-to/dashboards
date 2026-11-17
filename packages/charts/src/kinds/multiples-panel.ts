import type { Env, Series, TimeX } from "../data/types";
import { valueGrid, zeroLine } from "../marks/axes";
import type { Curve } from "../marks/lines";
import { seriesLine } from "../marks/series-line";
import { partsOf, type TickKind, tickText } from "../scale/calendar";
import type { TimeScale } from "../scale/time";
import type { Place, ValueAxis } from "../scale/value";
import type { Box, Paint, SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { INK, MUTED, TYPE } from "../theme";

// One panel of small multiples: the series' name and last value over a small plot, its grid,
// and its line with a wash under it. Which panels name the value ticks and the time is the
// grid's choice; a panel only draws what it is told to.

/** The room the name and value take over the plot. */
export const HEAD = 22;

const NAME = { size: TYPE.label, weight: 500 };
const VALUE = { size: TYPE.value, weight: 500 };
const TICK = { size: TYPE.tick };
/** Room between the first and last time labels, and between a panel's name and its value. */
const APART = 12;

export type PanelPlace = {
	series: Series;
	color: Paint;
	cell: Box;
	plot: Box;
	axis: ValueAxis;
	place: Place;
	time: TimeScale;
	/** Whether this panel names its value ticks, and the time under it. */
	ticks: boolean;
	times: boolean;
};

export type PanelLook = { x: TimeX; curve: Curve; ends: readonly string[]; env: Env };

/** The time axis' first and last bucket, each named as shortly as the one before allows. */
export function endTexts(x: TimeX, locale: string | undefined): string[] {
	const parts = partsOf(x);
	const kinds: Record<TimeX["grain"], TickKind> = {
		hour: "hour",
		day: "day",
		week: "day",
		month: "month",
		quarter: "month",
		year: "year",
	};
	const kind = kinds[x.grain];
	const first = parts[0];
	const last = parts.length > 1 ? parts.at(-1) : undefined;
	if (first === undefined) return [];
	const head = tickText(kind, { parts: first }, locale);
	return last === undefined
		? [head]
		: [head, tickText(kind, { parts: last, before: first }, locale)];
}

/** The time under a panel: its first bucket at the left, its last at the right, when both fit. */
function timeLabels(at: PanelPlace, look: PanelLook): SceneNode[] {
	const { plot } = at;
	const width = (text: string) => look.env.measure(text, TICK);
	const [first, last] = look.ends;
	const label = (text: string, x: number, anchor: "start" | "middle" | "end"): SceneNode => ({
		kind: "text",
		part: "tick",
		x,
		y: plot.y + plot.height + 9,
		text,
		size: TYPE.tick,
		fill: MUTED,
		anchor,
		baseline: "hanging",
	});
	if (first === undefined || width(first) > plot.width) return [];
	if (last === undefined) return [label(first, plot.x + plot.width / 2, "middle")];
	const both = width(first) + width(last) + APART <= plot.width;
	return [
		label(first, plot.x, "start"),
		...(both ? [label(last, plot.x + plot.width, "end")] : []),
	];
}

/** The name at the top left, cut to the room its value leaves, and the last value at the right. */
function title(at: PanelPlace, env: Env): SceneNode[] {
	const { cell, series } = at;
	const last = series.values.findLast((v) => v !== null) ?? null;
	const value = last === null ? "" : series.measure.text(last);
	const valueWidth = value === "" ? 0 : env.measure(value, VALUE);
	const showValue = value !== "" && valueWidth + 24 <= cell.width;
	const room = cell.width - (showValue ? valueWidth + APART : 0);
	const name = fitText(series.label, room, NAME, env.measure);
	const text = (x: number, words: { text: string; fill: Paint; anchor: "start" | "end" }) => ({
		kind: "text" as const,
		part: words.anchor === "start" ? "name" : "value",
		x,
		y: cell.y,
		size: TYPE.label,
		weight: 500,
		baseline: "hanging" as const,
		...words,
	});
	return [
		...(env.measure(name, NAME) <= room
			? [text(cell.x, { text: name, fill: INK, anchor: "start" })]
			: []),
		...(showValue ? [text(cell.x + cell.width, { text: value, fill: MUTED, anchor: "end" })] : []),
	];
}

/** A panel: its grid (with its tick labels when it names them), line, wash, name and value. */
export function panelNodes(at: PanelPlace, look: PanelLook): SceneNode[] {
	const { plot, place, series } = at;
	const tick = series.measure.tick;
	const grid = valueGrid(at.axis, { plot, place, tick }).filter(
		(node) => at.ticks || node.part !== "tick",
	);
	const base = Math.min(plot.y + plot.height, Math.max(plot.y, place(0)));
	const line = seriesLine(
		series,
		{ buckets: look.x.buckets, center: at.time.center, place },
		{ color: at.color, curve: look.curve, washTo: base },
	);
	return [
		...grid,
		{ kind: "group", part: "series", key: series.key, children: line },
		...zeroLine(at.axis, { plot, place }),
		...title(at, look.env),
		...(at.times ? timeLabels(at, look) : []),
	];
}
