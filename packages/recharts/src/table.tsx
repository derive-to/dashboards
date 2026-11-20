import {
	bucketName,
	formatCell,
	pointText,
	type TileRendererProps,
} from "@derive-to/dashboards-react";
import { NotDrawn } from "./axes";
import { type Focused, Marks } from "./marks";
import type { Series, toSeries } from "./series";

type Drawn = ReturnType<typeof toSeries>;

/**
 * A point's name wherever the kit writes it (its tooltip, its data table), by the React kit's
 * one rule for a bucket's name: "Nov 2026 (so far)" for a time bucket still running.
 */
export const pointName = (props: TileRendererProps, drawn: Drawn, place: number): string =>
	bucketName(drawn.points[place]?.x ?? "", drawn.buckets?.[place], props.messages);

/**
 * The answer's own cell behind a point of a series, formatted in its column, so an exact amount
 * reads exactly and each series keeps its unit; the drawn number when no row stands behind it.
 */
export function cellText(
	props: TileRendererProps,
	drawn: Drawn,
	at: { place: unknown; series: Series; value: unknown },
): string {
	const point = typeof at.place === "number" ? at.place : undefined;
	const own =
		point === undefined
			? undefined
			: pointText(props.answer, drawn, { point, series: at.series }, props);
	if (own !== undefined) return own;
	if (typeof at.value === "number") return formatCell(at.value, at.series.column, props);
	const v = at.value;
	return typeof v === "string" || typeof v === "boolean" || typeof v === "bigint" ? String(v) : "";
}

/**
 * The chart as a table, for screen readers: what a sighted reader gets from the picture and its
 * tooltips, read with a screen reader's table keys. Visually hidden and out of the tab order, so
 * a keyboard is never walked through every value; the picture itself is hidden from them.
 */
function ChartTable({
	drawn,
	props,
	kind,
}: {
	drawn: Drawn;
	props: TileRendererProps;
	kind: "line" | "bar";
}) {
	const { points, series } = drawn;
	// The table is hidden by a box around it: a table takes the width of what it holds whatever
	// width it is told, so the class on the table itself would widen a narrow page.
	return (
		<div className="dd-sr-only">
			<table>
				<caption>
					{props.messages.chartTable({ title: props.widget.title, kind, points: points.length })}
				</caption>
				<thead>
					<tr>
						<td />
						{series.map((s) => (
							<th key={s.key} scope="col">
								{s.label}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{points.map((point, place) => (
						<tr key={point.x}>
							<th scope="row">{pointName(props, drawn, place)}</th>
							{series.map((s) => (
								<td key={s.key}>
									{cellText(props, drawn, { place, series: s, value: point[s.key] })}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

/** What sits beside every chart: its keyboard path, what it does not draw, and its data table. */
export function Beside(at: {
	drawn: Drawn;
	props: TileRendererProps;
	kind: "line" | "bar";
	onFocusMark: (focused: Focused) => void;
}) {
	const { drawn, props } = at;
	return (
		<>
			<Marks
				drill={props.drill}
				drawn={drawn}
				rows={props.answer.rows.length}
				label={props.messages.chartPoints}
				onFocusMark={at.onFocusMark}
			/>
			<NotDrawn drawn={drawn} props={props} />
			<ChartTable drawn={drawn} props={props} kind={at.kind} />
		</>
	);
}
