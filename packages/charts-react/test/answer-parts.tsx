import { type Env, tableMeasure } from "@derive-to/dashboards-charts";
import type { ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, type TileDrill, type TileRendererProps } from "@derive-to/dashboards-react";
import { areaPlan } from "../src/kinds/area";
import { barPlan } from "../src/kinds/bar";
import { calendarPlan } from "../src/kinds/calendar";
import { chordPlan } from "../src/kinds/chord";
import { densityPlan } from "../src/kinds/density";
import { funnelPlan } from "../src/kinds/funnel";
import { heatmapPlan } from "../src/kinds/heatmap";
import { intervalPlan } from "../src/kinds/interval";
import { linePlan } from "../src/kinds/line";
import { loomPlan } from "../src/kinds/loom";
import { multiplesPlan } from "../src/kinds/multiples";
import { partsPlan } from "../src/kinds/parts";
import { scatterPlan } from "../src/kinds/scatter";
import { slopePlan } from "../src/kinds/slope";
import type { Planner } from "../src/plan-of";
import type { Kind, Plan } from "../src/plan-parts";
import { chartWords } from "../src/tiles";
import { fakeDrill, sealedDrill } from "./stubs";

// What the hand-written answers are made of: a receipt, columns, two weeks of time, and a
// tile's props for an answer. And every kind's planner by kind, for the laws that draw every
// kind of every answer (a tile imports only its own kind's, so no module of the kit holds them
// all).

export type { Kind, Plan } from "../src/plan-parts";
export { openOf, rowOf } from "../src/plan-parts";

const PLANNERS: Record<Kind, Planner> = {
	line: linePlan,
	bar: barPlan,
	area: areaPlan,
	multiples: multiplesPlan,
	heatmap: heatmapPlan,
	funnel: funnelPlan,
	parts: partsPlan,
	density: densityPlan,
	scatter: scatterPlan,
	slope: slopePlan,
	interval: intervalPlan,
	calendar: calendarPlan,
	chord: chordPlan,
	loom: loomPlan,
};

/** How a tile of a kind is drawn. */
export const planOf = (props: TileRendererProps, kind: Kind): Plan | undefined =>
	PLANNERS[kind](props);

export const receipt = {
	queryHash: "0",
	provider: "builtin",
	trust: "builtin" as const,
	sources: ["task"],
	answeredBy: "base",
	cache: "off" as const,
	calendar: { timezone: "UTC", weekStart: 1 as const, fiscalYearStartMonth: 1 },
	dataThrough: "2026-11-18T00:00:00Z",
	computedAt: "2026-11-18T00:00:00Z",
	consistency: "snapshot" as const,
	durationMs: 1,
	rowsReturned: 1,
	filter: { all: [] },
	coverage: { applied: [], dropped: [] },
	warnings: [],
};

export const WEEK: ResultColumn = {
	id: "t",
	role: "time",
	label: "Week",
	type: "time",
	grain: "week",
	member: "task.createdAt",
};
export const STATUS: ResultColumn = {
	id: "d1",
	role: "dimension",
	label: "Status",
	type: "string",
	member: "task.status",
};
export const PRIORITY: ResultColumn = {
	id: "d2",
	role: "dimension",
	label: "Priority",
	type: "string",
	member: "task.priority",
};
// Counts and sums add up, as the model's merge rule says of them; a rate does not.
export const TASKS: ResultColumn = {
	id: "m1",
	role: "measure",
	label: "Tasks",
	type: "int",
	additive: true,
};
export const HOURS: ResultColumn = {
	id: "m2",
	role: "measure",
	label: "Hours",
	type: "int",
	additive: true,
};
export const REVENUE: ResultColumn = {
	id: "m3",
	role: "measure",
	label: "Revenue",
	type: "decimal",
	unit: "USD",
	additive: true,
};
export const DONE: ResultColumn = {
	id: "m4",
	role: "measure",
	label: "Done",
	type: "float",
	format: "percent",
	fraction: true,
	additive: false,
};
export const AMOUNT: ResultColumn = {
	id: "m5",
	role: "measure",
	label: "Amount",
	type: "decimal",
	additive: true,
};
/** A count of something, a measure in the same unit as every other count. */
const count = (id: string, label: string): ResultColumn => ({
	id,
	role: "measure",
	label,
	type: "int",
	additive: true,
});
/** Three more counts, for an answer with more measures than a note names. */
export const MORE_COUNTS = [count("m6", "Bugs"), count("m7", "Reviews"), count("m8", "Deploys")];

/** Two weeks, the second still running, its instants to the microsecond as a server sends them. */
export const time = {
	grain: "week" as const,
	buckets: [
		{ label: "2026-11-09", from: "2026-11-09T00:00:00.000000Z", to: "2026-11-16T00:00:00.000000Z" },
		{
			label: "2026-11-16",
			from: "2026-11-16T00:00:00.000000Z",
			to: "2026-11-23T00:00:00.000000Z",
			partial: "end" as const,
		},
	],
};

export const answer = (
	columns: ResultColumn[],
	rows: TileAnswer["rows"],
	more = {},
): TileAnswer => ({
	widgetId: "w",
	columns,
	rows,
	status: "complete",
	receipt,
	drill: { execution: "e", answer: "a" },
	...more,
});

/** A tile's props for an answer. */
export const tileProps = (
	of: TileAnswer,
	kind: Kind,
	drill?: TileDrill,
	more: Partial<TileRendererProps> = {},
) =>
	({
		answer: of,
		widget: { kind, title: "Tasks", queries: {} },
		messages: ENGLISH,
		locale: "en-US",
		...(drill === undefined ? {} : { drill }),
		...more,
	}) satisfies TileRendererProps;

/** A tile's props whose drill names each mark by its row's raw x cell, as the dashboards name a mark that opens. */
export const rawNamedProps = (of: TileAnswer, kind: Kind) =>
	tileProps(
		of,
		kind,
		fakeDrill((row) => JSON.stringify(of.rows[Number(row)]?.[0])),
	);

/** A tile's props for an answer whose drill the server sealed closed on one row. */
export function sealedProps(of: TileAnswer, kind: Kind, closed: number) {
	const drill = {
		execution: "e",
		answer: "a",
		closed: [{ row: closed, code: "NO_FIELD" as const, reason: "" }],
	};
	const sealed = { ...of, drill };
	const opener = sealedDrill(sealed);
	return { ...tileProps(sealed, kind, opener), drill: opener };
}

/**
 * The room a tile draws its chart in, at a size: the dashboards' own words and the locale a
 * tile hands its chart, so a law judges the scene a tile draws, not one in the charts' defaults.
 */
export const tileEnv = (size: { width: number; height: number }): Env => ({
	...size,
	measure: tableMeasure,
	locale: "en-US",
	words: chartWords(ENGLISH),
});
