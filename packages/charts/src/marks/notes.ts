import type { EventMark, Reference } from "../data/types";
import type { Box, SceneNode } from "../scene/types";
import { MUTED, TYPE } from "../theme";

// What a chart is read against: a goal or an average as a dashed level line, named on the
// line; a moment (a launch, a price change) as an upright hairline, named at its top. Both are
// grey, so the data stays the only colour.

/** A dashed level line for each reference value on the axis, named above its left end. */
export function referenceLines(
	references: readonly Reference[],
	at: { plot: Box; place: (value: number) => number; text: (value: number) => string },
): SceneNode[] {
	const { plot } = at;
	return references.flatMap((reference): SceneNode[] => {
		const y = at.place(reference.value);
		if (y < plot.y || y > plot.y + plot.height) return [];
		return [
			{
				kind: "line",
				part: "reference",
				x1: plot.x,
				x2: plot.x + plot.width,
				y1: y,
				y2: y,
				stroke: MUTED,
				dash: "4 4",
			},
			{
				kind: "text",
				part: "reference",
				x: plot.x + 4,
				y: y - 5,
				text: `${reference.label} ${at.text(reference.value)}`,
				size: TYPE.tick,
				fill: MUTED,
				halo: true,
			},
		];
	});
}

/** An upright hairline at each moment inside the plot, named at its top. */
export function eventLines(
	events: readonly EventMark[],
	at: { plot: Box; x: (ms: number) => number },
): SceneNode[] {
	const { plot } = at;
	return events.flatMap((event): SceneNode[] => {
		const x = at.x(event.at);
		if (x < plot.x || x > plot.x + plot.width) return [];
		// The name sits on the side with more room.
		const left = x > plot.x + plot.width / 2;
		return [
			{
				kind: "line",
				part: "event",
				x1: x,
				x2: x,
				y1: plot.y,
				y2: plot.y + plot.height,
				stroke: MUTED,
				dash: "2 3",
			},
			{
				kind: "text",
				part: "event",
				x: x + (left ? -5 : 5),
				y: plot.y + 2,
				text: event.label,
				size: TYPE.tick,
				fill: MUTED,
				anchor: left ? "end" : "start",
				baseline: "hanging",
				halo: true,
			},
		];
	});
}
