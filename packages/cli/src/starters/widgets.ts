import {
	type CodeDashboard,
	type Model,
	memberLabel,
	type SourceDef,
	type StoredQuery,
} from "@derive-to/dashboards-core";
import { type Cardinality, categories, countOf, rankedJoin, shown, sourceOf } from "./model";

type Doc = CodeDashboard["document"];
type Widget = Doc["widgets"][string];
type Place = Doc["tabs"][number]["layout"][number];
type Control = NonNullable<Doc["controls"]>[number];

const last = (n: number, unit: "day" | "week") => ({ last: n, unit, includeCurrent: true });

/** What every widget of one source's starter shares: its name, label, count and time. */
type Ctx = { name: string; def: SourceDef; noun: string; count: string; time?: string };

/** A query of the source; over the last 30 days when it has a time and the query says no other. */
function query(ctx: Ctx, more: Omit<StoredQuery, "kind" | "source">): StoredQuery {
	const ranged = ctx.time === undefined || more.time !== undefined;
	return {
		kind: "aggregate",
		source: ctx.name,
		...more,
		...(ranged ? {} : { time: { dimension: ctx.time ?? "", range: last(30, "day") } }),
	};
}

/** Number tiles: the count, then up to three other measures, each against the 30 days before. */
function numbers(ctx: Ctx): [string, Widget][] {
	const others = Object.entries(ctx.def.measures)
		.filter(([m, d]) => m !== ctx.count && d.kind !== "count" && shown(d))
		.map(([m]) => m)
		.slice(0, 3);
	const compare =
		ctx.time === undefined
			? {}
			: {
					time: {
						dimension: ctx.time,
						range: last(30, "day"),
						compare: "previous_period" as const,
					},
				};
	return [ctx.count, ...others].map((m) => [
		m,
		{
			kind: "number",
			title: memberLabel(m, ctx.def.measures[m]?.label),
			queries: {
				main: query(ctx, { measures: [{ id: "m", measure: `${ctx.name}.${m}` }], ...compare }),
			},
		},
	]);
}

const trend = (ctx: Ctx, time: string): Widget => ({
	kind: "line",
	title: `${ctx.noun} per week`,
	queries: {
		main: query(ctx, {
			measures: [{ id: "n", measure: `${ctx.name}.${ctx.count}` }],
			time: { dimension: time, grain: "week", range: last(12, "week") },
			fill: "zero",
		}),
	},
});

const bar = (ctx: Ctx, dim: string): Widget => ({
	kind: "bar",
	title: `${ctx.noun} by ${memberLabel(dim, ctx.def.dimensions[dim]?.label).toLowerCase()}`,
	queries: {
		main: query(ctx, {
			measures: [{ id: "n", measure: `${ctx.name}.${ctx.count}` }],
			dimensions: [{ id: "d", member: `${ctx.name}.${dim}`, limit: 10, other: true }],
		}),
	},
});

const top = (ctx: Ctx, join: string, dim: string): Widget => ({
	kind: "table",
	title: `${ctx.noun} by ${memberLabel(join).toLowerCase()}`,
	queries: {
		main: query(ctx, {
			measures: [{ id: "n", measure: `${ctx.name}.${ctx.count}` }],
			dimensions: [{ id: "d", member: `${ctx.name}.${join}.${dim}` }],
			order: [{ id: "o", by: "n", dir: "desc" }],
			limit: 10,
			other: true,
			total: true,
		}),
	},
});

/**
 * Where each widget goes on the 12-column grid: numbers in a row, the trend under them with the
 * first bar beside it, the other bars two to a row, the table across the bottom.
 */
function layoutOf(
	numberIds: readonly string[],
	hasTrend: boolean,
	bars: readonly string[],
	table: boolean,
): Place[] {
	const places: Place[] = numberIds.map((widget, i) => ({ widget, x: i * 3, y: 0, w: 3, h: 2 }));
	if (hasTrend) places.push({ widget: "trend", x: 0, y: 2, w: bars.length > 0 ? 8 : 12, h: 4 });
	const rest = hasTrend ? bars.slice(1) : bars;
	if (hasTrend && bars[0] !== undefined) places.push({ widget: bars[0], x: 8, y: 2, w: 4, h: 4 });
	const below = hasTrend ? 6 : 2;
	for (const [i, widget] of rest.entries())
		places.push({ widget, x: (i % 2) * 6, y: below + 4 * Math.floor(i / 2), w: 6, h: 4 });
	const bottom = Math.max(...places.map((p) => p.y + p.h));
	if (table) places.push({ widget: "top", x: 0, y: bottom, w: 12, h: 5 });
	return places;
}

function controlsOf(ctx: Ctx, bars: readonly string[]): Control[] {
	const range: Control[] =
		ctx.time === undefined
			? []
			: [
					{
						id: "range",
						label: memberLabel(ctx.def.time ?? ""),
						kind: "date_range",
						presets: [last(7, "day"), last(30, "day"), last(90, "day")],
					},
				];
	return [
		...range,
		...bars.map(
			(dim): Control => ({
				id: dim,
				label: memberLabel(dim, ctx.def.dimensions[dim]?.label),
				kind: "filter",
				member: `${ctx.name}.${dim}`,
				ops: ["equals", "in", "notEquals", "notIn"],
				values: "lookup",
				multi: true,
			}),
		),
	];
}

/** One source's starter: its totals, its trend, its breakdowns, its top related rows, and controls for each. */
export function starterFor(model: Model, name: string, cardinality: Cardinality): CodeDashboard {
	const def = sourceOf(model, name);
	const count = countOf(def);
	if (count === undefined) throw new Error(`${name} has no plain count measure.`);
	const ctx: Ctx = {
		name,
		def,
		noun: memberLabel(name),
		count,
		...(def.time === undefined ? {} : { time: `${name}.${def.time}` }),
	};
	const dims = categories(name, def, cardinality).slice(0, 3);
	const ranked = rankedJoin(model, def);
	const tiles = numbers(ctx);
	const entries: [string, Widget][] = [
		...tiles,
		...(ctx.time === undefined ? [] : [["trend", trend(ctx, ctx.time)] as [string, Widget]]),
		...dims.map((d): [string, Widget] => [`by_${d}`, bar(ctx, d)]),
		...(ranked === undefined
			? []
			: [["top", top(ctx, ranked.join, ranked.dim)] as [string, Widget]]),
	];
	const widgets = Object.fromEntries(entries);
	const layout = layoutOf(
		tiles.map(([id]) => id),
		ctx.time !== undefined,
		dims.map((d) => `by_${d}`),
		ranked !== undefined,
	);
	const meta = {
		title: ctx.noun,
		description: `${ctx.noun}: totals, trend and breakdowns. A starter to edit.`,
	};
	const document: Doc = {
		specVersion: 1,
		meta,
		tabs: [{ id: "main", title: "Overview", layout }],
		widgets,
		controls: controlsOf(ctx, dims),
		scope: { bySource: {} },
	};
	return { key: name, document };
}
