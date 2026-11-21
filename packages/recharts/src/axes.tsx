import type { TileRendererProps } from "@derive-to/dashboards-react";
import { YAxis } from "recharts";
import { axisWidth, yAxis } from "./axis";
import type { toSeries } from "./series";

/**
 * The value axes: the first unit on the left; a second unit, when the chart has one, on the
 * right, so dollars and counts are never read on one scale.
 */
export function yAxes(drawn: ReturnType<typeof toSeries>, locale: string | undefined) {
	const sides = (["left", "right"] as const).filter((side) =>
		drawn.series.some((s) => s.axis === side),
	);
	return sides.map((side) => {
		// A line is a position: its axis leaves zero out when the values sit far above it.
		const axis = yAxis(
			drawn.series.filter((s) => s.axis === side),
			drawn.points,
			locale,
			{ zero: "near" },
		);
		return (
			<YAxis
				key={side}
				yAxisId={side}
				orientation={side}
				tickLine={false}
				axisLine={false}
				stroke="var(--dd-muted)"
				width={axisWidth(axis)}
				{...axis}
			/>
		);
	});
}

/** The values a chart leaves to the table (a third unit, or more than a split draws), named. */
export function NotDrawn({
	drawn,
	props,
}: {
	drawn: ReturnType<typeof toSeries>;
	props: TileRendererProps;
}) {
	if (drawn.notDrawn.length === 0) return null;
	return (
		<p className="dd-chart-note">{props.messages.notDrawn(drawn.notDrawn.map((c) => c.label))}</p>
	);
}
