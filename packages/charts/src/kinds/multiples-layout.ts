import { max } from "d3-array";
import type { Env, Header, Series, TimeTable } from "../data/types";
import { headerHeight } from "../layout/frame";
import { gutterOf, X_ROOM } from "../marks/axes";
import { timeScale } from "../scale/time";
import { placeOn, type ValueAxis, valueAxis } from "../scale/value";
import type { Box } from "../scene/types";
import { MUTED, paintsOf } from "../theme";
import { cellOf, panelGrid } from "./multiples-grid";
import { HEAD, type PanelPlace } from "./multiples-panel";

// Where small multiples' panels go: each series' value axis (one shared, or each its own), the
// room the header, the left ticks and the time leave, and the grid of panels in it. The series
// past the last panel that fits are counted, and a room too low for any panel draws none.

/** Room at the right for the end dot, and under the panels for the line that counts the rest. */
const RIGHT = 4;
const MORE = 20;
const SOURCE_ROOM = 22;
/** A plot this tall has room for the labels of four ticks; one lower than `LOWEST` is not drawn. */
export const ROOMY = 72;
const LOWEST = 24;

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

export type Layout = { panels: PanelPlace[]; room: Box; hidden: number };

/** The panels' places: the grid in the room the header, the left ticks and the time leave. */
export function layoutOf(
	table: TimeTable,
	options: Header & { shared?: boolean; columns?: number },
	at: { env: Env; count: number },
): Layout {
	const { env } = at;
	const shared = options.shared ?? true;
	const axes = axesOf(table, { shared, count: at.count });
	const paints = paintsOf(table.series);
	const gutter =
		max(table.series, (s, i) =>
			gutterOf(axes[i] ?? { min: 0, max: 1, ticks: [] }, s.measure.tick, env.measure),
		) ?? 0;
	const top = headerHeight(options);
	const x = shared ? gutter : 0;
	const bottom = X_ROOM + (options.source === undefined ? 0 : SOURCE_ROOM);
	const whole = { x, y: top, width: env.width - x - RIGHT, height: env.height - top - bottom };
	const count = table.series.length;
	// A room too low for one panel's name and a plot worth reading draws no panel at all.
	if (whole.height < HEAD + LOWEST) return { panels: [], room: whole, hidden: count };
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
