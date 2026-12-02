import {
	type Env,
	type EventMark,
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
// series read on the first unit's axis: a second unit would be read on the wrong scale. What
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
export type OverTime = { picture: PictureOf; panels?: boolean; previous?: readonly string[] };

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
	const series = firstAxis(drawn);
	const timed = timeTableOf(drawn, {
		...from,
		zone: props.answer.receipt.calendar.timezone,
		series,
		previous: how.previous,
	});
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
		empty: timed.data.series.every((s) => nothingOverTime(s)),
	};
}
