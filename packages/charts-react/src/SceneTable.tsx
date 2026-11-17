import type { HoverStop, Scene } from "@derive-to/dashboards-charts";
import type { CSSProperties } from "react";

// The chart as a table, for screen readers: what a sighted reader gets from the picture and its
// tooltips, read with a screen reader's table keys. It is made from the scene's own hover stops,
// so every kind of chart has one, and it says exactly what the tooltips say.

/** Out of sight but read: set inline, so the table never shows on a page with no stylesheet. */
export const HIDDEN: CSSProperties = {
	position: "absolute",
	width: 1,
	height: 1,
	padding: 0,
	margin: -1,
	overflow: "hidden",
	clipPath: "inset(50%)",
	whiteSpace: "nowrap",
	border: 0,
};

/** Every item label the stops hold, in the order they first appear: the table's columns. */
function columnsOf(stops: readonly HoverStop[]): string[] {
	return [...new Set(stops.flatMap((stop) => stop.items.map((item) => item.label)))];
}

/** A stop's value under a column: its value and what it is read against; empty where it has none. */
function cellOf(stop: HoverStop, label: string): string {
	const item = stop.items.find((i) => i.label === label);
	if (item === undefined) return "";
	return item.aside === undefined ? item.value : `${item.value} (${item.aside})`;
}

/** A visually hidden table of the scene's stops: a row per stop, a column per item label. */
export function SceneTable({ scene }: { scene: Scene }) {
	const stops = scene.hover?.stops ?? [];
	if (stops.length === 0) return null;
	const columns = columnsOf(stops);
	return (
		<table className="dd-c-table" style={HIDDEN}>
			<caption>{scene.summary}</caption>
			<thead>
				<tr>
					<td />
					{columns.map((label) => (
						<th key={label} scope="col">
							{label}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{stops.map((stop, i) => (
					// Two stops may share a title (two hours named alike); the place keeps them apart.
					<tr key={`${String(i)}-${stop.title}`}>
						<th scope="row">
							{stop.note === undefined ? stop.title : `${stop.title} (${stop.note})`}
						</th>
						{columns.map((label) => (
							<td key={label}>{cellOf(stop, label)}</td>
						))}
					</tr>
				))}
			</tbody>
		</table>
	);
}
