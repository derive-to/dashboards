import type { TileRendererProps } from "@derive-to/dashboards-react";
import type { Drawn, Series } from "./series";

/** The line a series draws: its own column, or for a split chart the value it splits. */
const entryOf = (s: Series) => s.column.id;

/** Opens the drill of the row behind a point of a series, if a row stands behind it. */
export function openPoint(
	drill: TileRendererProps["drill"],
	drawn: Drawn,
	at: { point: number; series: Series },
): void {
	const row = drawn.rowAt(at.point, at.series.key);
	if (drill !== undefined && row !== undefined) drill.open(row, entryOf(at.series));
}

/** The mark a keyboard is on: its point and series. */
export type Focused = { point: number; key: string } | null;

/**
 * Every mark that opens, as a list of buttons a keyboard reaches, so the chart opens without a
 * pointer. The list stays visually hidden and out of the chart's layout; the chart outlines the
 * mark that has focus (`onFocusMark`). Each says its group and value, as a screen reader reads
 * it. Nothing when drilling is off.
 */
export function Marks({
	drill,
	drawn,
	rows,
	onFocusMark,
}: {
	drill: TileRendererProps["drill"];
	drawn: Drawn;
	rows: number;
	onFocusMark: (focused: Focused) => void;
}) {
	if (drill === undefined) return null;
	const marks = drawn.points.flatMap((_p, i) =>
		drawn.series.flatMap((s) => {
			const row = drawn.rowAt(i, s.key);
			const props = row === undefined || row >= rows ? undefined : drill.props(row, entryOf(s));
			return props === undefined
				? []
				: [{ key: `${String(i)}-${s.key}`, point: i, series: s.key, props }];
		}),
	);
	if (marks.length === 0) return null;
	return (
		<ul className="dd-chart-marks">
			{marks.map(({ key, point, series, props: { role: _role, tabIndex: _tab, ...props } }) => (
				<li key={key}>
					<button
						type="button"
						{...props}
						onFocus={() => {
							onFocusMark({ point, key: series });
						}}
						onBlur={() => {
							onFocusMark(null);
						}}
					>
						{props["aria-label"]}
					</button>
				</li>
			))}
		</ul>
	);
}
