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

/** A column of the table: the items it holds, and the label over it. */
type Column = { id: string; label: string };

/**
 * Each item's column. An item key that recurs across stops is a series: its items share a
 * column, and two series named alike keep a column each. A key that never recurs names one
 * mark (a ranked bar, a grid cell); such items share a column by their label, the second of
 * a label within one stop a column of its own.
 */
function columnIdsOf(stops: readonly HoverStop[]): string[][] {
	const seen = new Map<string, number>();
	for (const key of stops.flatMap((stop) => [...new Set(stop.items.map((item) => item.key))]))
		seen.set(key, (seen.get(key) ?? 0) + 1);
	return stops.map((stop) => {
		const named = new Map<string, number>();
		return stop.items.map((item) => {
			if ((seen.get(item.key) ?? 0) > 1) return `key:${item.key}`;
			const nth = named.get(item.label) ?? 0;
			named.set(item.label, nth + 1);
			return `label:${String(nth)}:${item.label}`;
		});
	});
}

/** The table's columns in the order they first appear, each named by its first item's label. */
function columnsOf(stops: readonly HoverStop[], ids: readonly (readonly string[])[]): Column[] {
	const columns = new Map<string, Column>();
	for (const [s, stop] of stops.entries())
		for (const [i, item] of stop.items.entries()) {
			const id = ids[s]?.[i] ?? "";
			if (!columns.has(id)) columns.set(id, { id, label: item.label });
		}
	return [...columns.values()];
}

/** An item's value and what it is read against. */
const cellText = (item: HoverStop["items"][number]) =>
	item.aside === undefined ? item.value : `${item.value} (${item.aside})`;

/**
 * A visually hidden table of the scene's stops: a row per stop, a column per series. It has no
 * caption: it sits inside the chart's group, whose name is the summary, so a caption would say
 * the summary a second time, and a short one would be a word of its own in every language.
 */
export function SceneTable({ scene }: { scene: Scene }) {
	const stops = scene.hover?.stops ?? [];
	if (stops.length === 0) return null;
	const ids = columnIdsOf(stops);
	const columns = columnsOf(stops, ids);
	return (
		<table className="dd-c-table" style={HIDDEN}>
			<thead>
				<tr>
					<td />
					{columns.map((column) => (
						<th key={column.id} scope="col">
							{column.label}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{stops.map((stop, s) => {
					const cells = new Map(stop.items.map((item, i) => [ids[s]?.[i], cellText(item)]));
					return (
						// Two stops may share a title (two hours named alike); the place keeps them apart.
						<tr key={`${String(s)}-${stop.title}`}>
							<th scope="row">
								{stop.note === undefined ? stop.title : `${stop.title} (${stop.note})`}
							</th>
							{columns.map((column) => (
								<td key={column.id}>{cells.get(column.id) ?? ""}</td>
							))}
						</tr>
					);
				})}
			</tbody>
		</table>
	);
}
