import type { TileRendererProps } from "@derive-to/dashboards-react";
import type { Drawn, Series } from "./series";

/** The line a series draws: its own column, or for a split chart the value it splits. */
export const entryOf = (s: Series) => s.column.id;

/** Opens the drill of the row behind a point of a series, if a row stands behind it. */
export function openPoint(
	drill: TileRendererProps["drill"],
	drawn: Drawn,
	at: { point: number; series: Series },
): void {
	const row = drawn.rowAt(at.point, at.series.key);
	if (drill !== undefined && row !== undefined) drill.open(row, entryOf(at.series));
}

/**
 * Every mark that opens, as a list of buttons a keyboard reaches: hidden until one has focus,
 * so the chart opens without a pointer. Each says its group and value, as a screen reader
 * reads it. Nothing when drilling is off.
 */
export function Marks({
	drill,
	drawn,
	rows,
}: {
	drill: TileRendererProps["drill"];
	drawn: Drawn;
	rows: number;
}) {
	if (drill === undefined) return null;
	const marks = drawn.points.flatMap((_p, i) =>
		drawn.series.flatMap((s) => {
			const row = drawn.rowAt(i, s.key);
			const props = row === undefined || row >= rows ? undefined : drill.props(row, entryOf(s));
			return props === undefined ? [] : [{ key: `${String(i)}-${s.key}`, props }];
		}),
	);
	if (marks.length === 0) return null;
	return (
		<ul className="dd-chart-marks">
			{marks.map(({ key, props }) => (
				<li key={key}>
					<button type="button" {...props} role={undefined} tabIndex={undefined}>
						{props["aria-label"]}
					</button>
				</li>
			))}
		</ul>
	);
}
