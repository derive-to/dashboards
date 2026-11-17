import { ENGLISH, type Env, type Series, type TimeTable } from "../data/types";
import { X_ROOM } from "../marks/axes";
import { bucketTitle, partsOf } from "../scale/calendar";
import { running } from "../scale/time";
import type { Box, HoverStop, SceneNode } from "../scene/types";
import { MUTED, TYPE } from "../theme";
import type { PanelPlace } from "./multiples-panel";

// What small multiples say besides their lines: each bucket's whole name, what a pointer finds at
// each point, the line that counts the series left out, and the summary.

/** Each bucket's whole name, for a tooltip and the summary. */
export function titlesOf(table: TimeTable, env: Env): string[] {
	const parts = partsOf(table.x);
	return table.x.buckets.map((bucket, i) => {
		const own = parts[i];
		return own === undefined
			? bucket.label
			: bucketTitle(bucket, { parts: own, grain: table.x.grain }, env.locale);
	});
}

/**
 * A stop at each point of each panel. The pointer finds the nearest point across all the panels,
 * not only in the panel it is over: near a panel's edge, a point of the panel beside it may win.
 */
export function stopsOf(
	table: TimeTable,
	panels: readonly PanelPlace[],
	at: { titles: readonly string[]; env: Env },
): HoverStop[] {
	const words = at.env.words ?? ENGLISH;
	return panels.flatMap(({ series, color, place, time }) =>
		table.x.buckets.flatMap((bucket, i): HoverStop[] => {
			const value = series.values[i] ?? null;
			if (value === null) return [];
			const x = time.center(i);
			const y = place(value);
			const item = {
				key: series.key,
				label: series.label,
				value: series.measure.text(value),
				color,
				x,
				y,
			};
			const note = running(bucket) ? { note: words.soFar } : {};
			return [{ x, y, title: at.titles[i] ?? bucket.label, items: [item], ...note }];
		}),
	);
}

/** "Highest at the end: North, 12,400; lowest: South, 2,100." */
function ends(series: readonly Series[]): string {
	const last = series.flatMap((s) => {
		const value = s.values.findLast((v) => v !== null) ?? null;
		return value === null ? [] : [{ s, value }];
	});
	const sorted = last.toSorted((a, b) => b.value - a.value);
	const high = sorted[0];
	const low = sorted.at(-1);
	if (high === undefined || low === undefined || sorted.length < 2) return "";
	const say = (e: { s: Series; value: number }) => `${e.s.label}, ${e.s.measure.text(e.value)}`;
	return ` Highest at the end: ${say(high)}; lowest: ${say(low)}.`;
}

/** What the chart shows, in words. */
export function summaryOf(
	table: TimeTable,
	at: { titles: readonly string[]; shared: boolean; hidden: number },
): string {
	const measure = table.series[0]?.measure.label;
	const first = at.titles[0];
	const last = at.titles.at(-1);
	const span = first === undefined || last === undefined ? "" : `, ${first} to ${last}`;
	const own = at.shared
		? ""
		: " Each panel has its own scale, so heights cannot be compared across panels.";
	// The summary is English for now; the words drawn on the chart come from the host's `Words`.
	const more = at.hidden > 0 ? ` ${String(at.hidden)} more series are not drawn.` : "";
	const of = measure === undefined ? "" : ` of ${measure}`;
	const count = String(table.series.length);
	return `Small multiples${of}, ${count} series${span}.${own}${ends(table.series)}${more}`;
}

/** The line under the panels that counts the series left out: "and 5 more". */
export function moreLine(hidden: number, at: { room: Box; drawn: number; env: Env }): SceneNode[] {
	// With no room for a panel there is no room for the line either; the summary still counts.
	if (hidden <= 0 || at.drawn === 0) return [];
	const { room, env } = at;
	return [
		{
			kind: "text",
			part: "more",
			x: 0,
			y: room.y + room.height + X_ROOM + 2,
			text: (env.words ?? ENGLISH).more(hidden),
			size: TYPE.label,
			fill: MUTED,
			baseline: "hanging",
		},
	];
}
