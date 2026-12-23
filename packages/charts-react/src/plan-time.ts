import {
	type Env,
	type EventMark,
	PALETTE,
	pairKey,
	type Scene,
	type TimeTable,
} from "@derive-to/dashboards-charts";
import { roleOf } from "@derive-to/dashboards-core";
import type { Drawn, TileRendererProps } from "@derive-to/dashboards-react";
import { type From, timeTableOf } from "./from-answer";
import { noteMarks } from "./note-marks";
import { byKey, type Kind, leftOut, nothingOverTime, type Plan } from "./plan-parts";

// A chart over time: lines, columns, a stacked area or a small chart per series, each of the
// series read on the first unit's axis: a second unit would be read on the wrong scale. Small
// charts with a scale each (`ownScales`) draw every unit, each on its own axis. What
// picture is drawn is the kind's own (`kinds/*.ts`), handed in: this file imports no kind of
// chart, so a tile of one kind bundles that kind alone.

/** A picture of a table over time, and the kind of chart it is, which the tile's caption names. */
type Picture = { drew: Kind; draw: (data: TimeTable, env: Env) => Scene };

/**
 * How a kind pictures a table over time, from the tile and what it draws. `marks`: the moments
 * its tile's notes and unusual points mark (`noteMarks`); a kind that draws no moments leaves them.
 */
type PictureOf = (
	props: TileRendererProps,
	drawn: Drawn,
	data: TimeTable,
	marks: readonly EventMark[],
) => Picture;

/**
 * How a kind over time draws: its picture, whether a stop is keyed by series and bucket (a small
 * chart's), and the series that carry their values in the comparison period (`previous`, by
 * series key: what a line is filled to). No other series carries them.
 */
export type OverTime = {
	picture: PictureOf;
	panels?: boolean;
	previous?: readonly string[];
	/** Its marks are filled (columns, a stacked area): it keeps to the palette's colours (`fewest`). */
	filled?: boolean;
	/**
	 * Each series is read on a scale of its own (small charts, each with its own axis): a second
	 * unit has its own axis too, so it is drawn, never left to the table.
	 */
	ownScales?: boolean;
};

/** The series read on the first unit's axis: the ones a chart over time may draw. */
export const firstAxis = (drawn: Drawn) => drawn.series.filter((s) => s.axis === "left");

/**
 * A scene with what the tile says of the options it left out added to what the chart says under
 * itself (`Scene.footnote`), which the tile shows under the picture: a tile never drops an option
 * a widget sets without saying so.
 */
export function withNotes(scene: Scene, notes: readonly string[]): Scene {
	if (notes.length === 0) return scene;
	const footnote = [...(scene.footnote === undefined ? [] : [scene.footnote]), ...notes].join(" ");
	return { ...scene, footnote };
}

/**
 * A plan drawn instead of a tile's own kind, with what the tile says of why under it: a tile
 * that cannot draw its kind from an answer draws another picture, and says what its kind needs.
 */
export const instead = (plan: Plan | undefined, why: string): Plan | undefined =>
	plan === undefined
		? undefined
		: { ...plan, draw: (env, how) => withNotes(plan.draw(env, how), [`${why}.`]) };

/** Whether the answer has a time bucket: what a kind with no time axis cannot draw. */
export const hasTimeAxis = (props: TileRendererProps) =>
	props.answer.columns.some((column) => roleOf(column) === "time");

/** How much a series holds over the chart: its values' size, added up. */
const sizeOf = (values: readonly (number | null)[]) =>
	values.reduce<number>(
		(sum, v) => (v === null || !Number.isFinite(v) ? sum : sum + Math.abs(v)),
		0,
	);

/** What a tile of stacked columns or bands is drawn with. */
export type StackedTileProps = TileRendererProps & {
	/** Draw every series, however many, where a stack without its smaller parts would read short. */
	everySeries?: boolean;
};

/** The same picture with no series left out for want of a colour of its own. */
export const everySeriesOf = (how: OverTime): OverTime => ({ ...how, filled: false });

/**
 * The series a chart over time draws: all of them, or, past the palette, the largest few and
 * Other. A colour worn twice is told apart by a dashed or hollow mark, which on two dozen
 * stacked series reads as a broken chart; the series left out are named under it instead.
 */
function fewest(series: readonly { key: string; other?: boolean }[], data: TimeTable) {
	const own = series.filter((s) => s.other !== true);
	if (own.length <= PALETTE) return;
	const size = new Map(data.series.map((s) => [s.key, sizeOf(s.values)]));
	const kept = new Set(
		own
			.toSorted((a, b) => (size.get(b.key) ?? 0) - (size.get(a.key) ?? 0))
			.slice(0, PALETTE)
			.map((s) => s.key),
	);
	return (s: { key: string; other?: boolean }) => s.other === true || kept.has(s.key);
}

/**
 * A chart over time, when the answer has a time axis with a bucket for some point. A point with
 * no bucket is named under the chart, never silently dropped.
 */
export function overTime(
	props: TileRendererProps,
	drawn: Drawn,
	how: OverTime,
	from: From,
): Plan | undefined {
	const axis = how.ownScales === true ? drawn.series : firstAxis(drawn);
	const tableOf = (series: typeof axis) =>
		timeTableOf(drawn, {
			...from,
			zone: props.answer.receipt.calendar.timezone,
			series,
			previous: how.previous,
		});
	const whole = tableOf(axis);
	if (whole === undefined) return undefined;
	// A line told apart by its dashes still reads; a filled mark told apart so reads as broken.
	const keep = how.filled === true ? fewest(axis, whole.data) : undefined;
	const series = keep === undefined ? axis : axis.filter((s) => keep(s));
	const timed = keep === undefined ? whole : tableOf(series);
	if (timed === undefined) return undefined;
	const marks = noteMarks(props, timed.data, timed.pointOf);
	const picture = how.picture(props, drawn, timed.data, marks);
	const right = drawn.series.filter((s) => !series.includes(s)).map((s) => s.label);
	// A small chart's stop is keyed by its series and its bucket; any other chart's by its bucket.
	const points =
		how.panels === true
			? new Map(
					series.flatMap((s) =>
						[...timed.pointOf].map(([label, point]) => [pairKey(s.key, label), point] as const),
					),
				)
			: timed.pointOf;
	return {
		drawn,
		drew: picture.drew,
		draw: (env) => picture.draw(timed.data, env),
		pointOf: byKey(points),
		seriesOf: (item) => series.find((s) => s.key === item.key),
		notDrawn: leftOut(right, { drawn, props, more: timed.unplaced }),
		points: timed.data.x.buckets.length,
		empty: timed.data.series.every((s) => nothingOverTime(s, timed.data.x.grain)),
	};
}
