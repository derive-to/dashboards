import { max, min } from "d3-array";
import { cleanTable } from "../data/clean";
import type { Env, Header, TimeTable } from "../data/types";
import { headerNodes } from "../layout/frame";
import type { Scene } from "../scene/types";
import { layoutOf, ROOMY } from "./multiples-layout";
import { endTexts, HEAD, type PanelLook, panelNodes } from "./multiples-panel";
import { moreLine, stopsOf, summaryOf, titlesOf } from "./multiples-words";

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

/** Small multiples of series over time: one panel each, on one axis unless told otherwise. */
export function multiplesChart(given: TimeTable, options: MultiplesOptions, env: Env): Scene {
	const table = cleanTable(given);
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
	const left = Math.min(min(plots, (p) => p.x) ?? room.x, room.x);
	const right = Math.max(max(plots, (p) => p.x + p.width) ?? 0, left + 1);
	const bottom = Math.max(max(plots, (p) => p.y + p.height) ?? 0, room.y + 1);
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
			...moreLine(hidden, { room, drawn: panels.length, env }),
		],
		hover: { snap: "nearest", stops: stopsOf(table, panels, { titles, env }) },
	};
}
