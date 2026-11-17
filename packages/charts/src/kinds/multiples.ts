import { ENGLISH, type Env, type Header, type Series, type TimeTable } from "../data/types";
import { headerHeight, headerNodes } from "../layout/frame";
import { gutterOf, X_ROOM } from "../marks/axes";
import { bucketTitle, partsOf } from "../scale/calendar";
import { running, timeScale } from "../scale/time";
import { placeOn, type ValueAxis, valueAxis } from "../scale/value";
import type { Box, HoverStop, Scene, SceneNode } from "../scene/types";
import { MUTED, paintsOf, TYPE } from "../theme";
import { cellOf, panelGrid } from "./multiples-grid";
import { endTexts, HEAD, type PanelLook, type PanelPlace, panelNodes } from "./multiples-panel";

// Small multiples: one small panel per series, all the same size and, by default, all on one
// value axis, so a reader compares the series by their heights without reading a number. Only
// the left column names the value ticks and only the lowest panels name the time, since every
// panel reads against the same ones. With `shared: false` each panel has its own axis, names
// its own ticks, and the summary says the panels cannot be compared by height.

export type MultiplesOptions = Header & {
	curve?: PanelLook["curve"];
	/** One value axis for every panel (the default), or each its own. */
	shared?: boolean;
	/** How many panels across; from the width when left out. */
	columns?: number;
};

/** Room at the right for the end dot, and under the panels for the line that counts the rest. */
const RIGHT = 4;
const MORE = 20;
const SOURCE_ROOM = 22;
/** A plot this tall has room for the labels of four ticks. */
const ROOMY = 72;

/** The values a series' panel must reach, its comparison period's too. */
const valuesIn = (series: readonly Series[]) =>
	series.flatMap((s) =>
		[...s.values, ...(s.previous ?? [])].filter((v): v is number => v !== null),
	);

/** Each series' axis: one over them all, or each its own, with few lines, so a panel stays quiet. */
function axesOf(table: TimeTable, at: { shared: boolean; count: number }): ValueAxis[] {
	const axisOf = (series: readonly Series[]) =>
		valueAxis(valuesIn(series), {
			zero: "near",
			count: at.count,
			...(series[0]?.measure.whole === true ? { whole: true } : {}),
		});
	const all = axisOf(table.series);
	return table.series.map((s) => (at.shared ? all : axisOf([s])));
}

/** Each bucket's whole name, for a tooltip and the summary. */
function titlesOf(table: TimeTable, env: Env): string[] {
	const parts = partsOf(table.x);
	return table.x.buckets.map((bucket, i) => {
		const own = parts[i];
		return own === undefined
			? bucket.label
			: bucketTitle(bucket, { parts: own, grain: table.x.grain }, env.locale);
	});
}

type Layout = { panels: PanelPlace[]; room: Box; hidden: number };

/** The panels' places: the grid in the room the header, the left ticks and the time leave. */
function layoutOf(
	table: TimeTable,
	options: MultiplesOptions,
	at: { env: Env; count: number },
): Layout {
	const { env } = at;
	const shared = options.shared ?? true;
	const axes = axesOf(table, { shared, count: at.count });
	const paints = paintsOf(table.series);
	const gutter = Math.max(
		0,
		...table.series.map((s, i) =>
			gutterOf(axes[i] ?? { min: 0, max: 1, ticks: [] }, s.measure.tick, env.measure),
		),
	);
	const top = headerHeight(options);
	const x = shared ? gutter : 0;
	const bottom = X_ROOM + (options.source === undefined ? 0 : SOURCE_ROOM);
	const whole = { x, y: top, width: env.width - x - RIGHT, height: env.height - top - bottom };
	const count = table.series.length;
	const all = panelGrid(count, whole, options.columns);
	const room = all.shown < count ? { ...whole, height: whole.height - MORE } : whole;
	const grid = all.shown < count ? panelGrid(count, room, options.columns) : all;
	const inset = shared ? 0 : gutter;
	const panels = table.series.slice(0, grid.shown).map((series, i): PanelPlace => {
		const cell = cellOf(grid, room, i);
		const plot = {
			x: cell.x + inset,
			y: cell.y + HEAD,
			width: Math.max(1, cell.width - inset),
			height: Math.max(1, cell.height - HEAD),
		};
		const axis = axes[i] ?? { min: 0, max: 1, ticks: [] };
		return {
			series,
			color: paints[i] ?? MUTED,
			cell,
			plot,
			axis,
			place: placeOn(axis, plot.y + plot.height, plot.y),
			time: timeScale(table.x, { from: plot.x, to: plot.x + plot.width }, false),
			ticks: !shared || i % grid.columns === 0,
			times: i + grid.columns >= grid.shown,
		};
	});
	return { panels, room, hidden: count - grid.shown };
}

/** A stop at each point of each panel: the pointer finds the nearest point in the panel it is over. */
function stopsOf(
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
function summaryOf(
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
	const more = at.hidden > 0 ? ` ${String(at.hidden)} more series are not drawn.` : "";
	const of = measure === undefined ? "" : ` of ${measure}`;
	const count = String(table.series.length);
	return `Small multiples${of}, ${count} series${span}.${own}${ends(table.series)}${more}`;
}

/** The line under the panels that counts the series left out: "and 5 more". */
function moreLine(hidden: number, room: Box): SceneNode[] {
	if (hidden <= 0) return [];
	return [
		{
			kind: "text",
			part: "more",
			x: 0,
			y: room.y + room.height + X_ROOM + 2,
			text: `and ${String(hidden)} more`,
			size: TYPE.label,
			fill: MUTED,
			baseline: "hanging",
		},
	];
}

/** Small multiples of series over time: one panel each, on one axis unless told otherwise. */
export function multiplesChart(table: TimeTable, options: MultiplesOptions, env: Env): Scene {
	// Three lines where a panel has room for their labels; two in a short panel.
	const roomy = layoutOf(table, options, { env, count: 3 });
	const short = roomy.panels.some((p) => p.plot.height < ROOMY);
	const { panels, room, hidden } = short ? layoutOf(table, options, { env, count: 2 }) : roomy;
	const titles = titlesOf(table, env);
	const look = {
		x: table.x,
		curve: options.curve ?? "straight",
		ends: endTexts(table.x, env.locale),
		env,
	};
	const plots = panels.map((p) => p.plot);
	const left = Math.min(...plots.map((p) => p.x), room.x);
	const right = Math.max(...plots.map((p) => p.x + p.width), left + 1);
	const bottom = Math.max(...plots.map((p) => p.y + p.height), room.y + 1);
	return {
		width: env.width,
		height: env.height,
		plot: {
			x: left,
			y: room.y + HEAD,
			width: right - left,
			height: Math.max(1, bottom - room.y - HEAD),
		},
		summary: summaryOf(table, { titles, shared: options.shared ?? true, hidden }),
		nodes: [
			...headerNodes(env, options),
			...panels.flatMap((panel) => panelNodes(panel, look)),
			...moreLine(hidden, room),
		],
		hover: { snap: "nearest", stops: stopsOf(table, panels, { titles, env }) },
	};
}
