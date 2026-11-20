import type { Series } from "../data/types";
import { zeroOn } from "../marks/axes";
import { thinningStep } from "../marks/budget";
import { linePoints, pointsOf, seriesLine } from "../marks/series-line";
import { LINE_KEPT } from "../marks/thin";
import type { Paint, SceneNode } from "../scene/types";
import { MARK, OTHER, repeatsOf } from "../theme";
import type { Curve, Painted, TimePlot } from "./time-chart";

// A line chart's marks: one line per series, the grey context under the series in colour, and
// a wash under a line that stands alone.

/** A series as its line is drawn: in its colour, or quiet (grey context) when others have the focus. */
export type LineSeries = { series: Series; color: Paint; quiet: boolean };

/** What the lines are drawn with: where they go, how they bend, and whether they are washed. */
export type LineAt = { frame: TimePlot; curve?: Curve | undefined; wash?: boolean | undefined };

/** The lines: grey context first, then the series in reverse, so the first is drawn on top. */
export function lineNodes(drawn: readonly LineSeries[], at: LineAt): Painted {
	const { frame } = at;
	const { plot, place, time } = frame;
	const washed = at.wash ?? drawn.length === 1;
	const step = thinningStep(
		drawn.reduce((sum, d) => sum + linePoints(d.series, washed && !d.quiet), 0),
		LINE_KEPT,
		frame.buckets.length / Math.max(1, plot.width),
	);
	const where = { buckets: frame.buckets, center: time.center, place, step };
	// A wash fills down to zero, or is not drawn: filled to a floor above zero, it would say that floor is nothing.
	const base = zeroOn(frame.axis, place);
	const order = [...drawn.filter((d) => d.quiet), ...drawn.filter((d) => !d.quiet).toReversed()];
	const repeats = repeatsOf(drawn.map((d) => (d.quiet ? OTHER : d.color)));
	const nodes = order.map(
		(d): SceneNode => ({
			kind: "group",
			part: "series",
			key: d.series.key,
			children: seriesLine(d.series, where, {
				color: d.color,
				curve: at.curve ?? "straight",
				...(d.quiet ? { quiet: true } : {}),
				...(repeats[drawn.indexOf(d)] === true ? { dash: MARK.repeat } : {}),
				...(washed && !d.quiet && base !== undefined ? { washTo: base } : {}),
			}),
		}),
	);
	// Each series' points, worked out once: a pointer and the notes ask for them bucket by bucket.
	const points = new Map(drawn.map(({ series }) => [series, pointsOf(series.values, where)]));
	return {
		nodes,
		labelY: (i) => {
			const value = drawn[i]?.series.values.findLast((v) => v !== null) ?? null;
			return value === null ? undefined : place(value);
		},
		dotY: (series, i) => points.get(series)?.[i]?.y,
	};
}
