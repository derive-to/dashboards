import {
	type Cell,
	DRILL_REASONS,
	type DrillAbilities,
	type DrillCan,
	type DrillField,
	type DrillReason,
	type DrillSummary,
	isMark,
	type ResultCell,
	resultColumns,
	type WireQuery,
} from "@derive-to/dashboards-core";
import {
	composeDrill,
	drillMeasure,
	EngineError,
	type LineSemantics,
	lineScopes,
	measuresOnly,
	parentQuery,
	type Scope,
	scopedLines,
	scopeSteps,
	summaryQuery,
	trendDimension,
} from "@derive-to/dashboards-core/engine";
import { clockOf, drillRead, mayRead, readableFor } from "./drill-access";
import type { Opened } from "./drill-open";
import { numberOf } from "./drill-totals";
import type { Answered } from "./execute";
import { servesRecords } from "./reading";

/** A value cell as a plain cell: a mark (Other, Total) has no value of its own here. */
const plainCell = (cell: ResultCell | undefined): Cell =>
	cell === undefined || isMark(cell) ? null : cell;

/** A line's value in an answer of one row, at its column; refused when the answer has no such column. */
export function lineValue(answer: Answered, line: string): Cell {
	const at = answer.columns.findIndex((c) => c.id === line);
	if (at < 0)
		throw new EngineError("SELECTION_INVALID", `The drill's answer has no line "${line}".`);
	return plainCell(answer.rows[0]?.[at]);
}

const ON: DrillCan = { ok: true };
export const off = (code: DrillReason): DrillCan => ({
	ok: false,
	code,
	reason: DRILL_REASONS[code],
});

/** Whether this viewer may see a source's rows as items: `view` on its records. */
function mayList(o: Opened, source: string): Promise<boolean> {
	const { principal } = o.scope;
	if (principal.channel !== "user") return Promise.resolve(false);
	const can = o.x.rt.options.access.can;
	return Promise.resolve(can(principal.viewer, "view", { kind: "records", source }));
}

/** Whether Items can list: the line lists rows, the data layer serves them, and the viewer may see them. */
async function itemsCan(o: Opened, line: LineSemantics): Promise<DrillCan> {
	if (!line.items.ok) return line.items;
	const { source } = o.x.query;
	if (!servesRecords({ options: o.x.rt.options, request: o.x.request, source }))
		return off("RECORDS_UNAVAILABLE");
	return (await mayList(o, source)) ? ON : off("RECORDS_DENIED");
}

/** Whether Over time can draw: a time field the viewer may read. */
async function trendCan(o: Opened): Promise<DrillCan> {
	const time = trendDimension(o.x.rt.options.model, o.x.query);
	return time !== undefined && (await mayRead(o, time)) ? ON : off("NO_TIME");
}

/** Which views a drill can show, and why not; no statement runs. */
export async function abilities(
	o: Opened,
	line: LineSemantics,
	offered: readonly DrillField[],
): Promise<DrillAbilities> {
	const [items, trend] = await Promise.all([itemsCan(o, line), trendCan(o)]);
	return {
		breakdown: offered.length > 0 ? ON : off("NO_FIELD"),
		trend,
		items,
		explanation: line.semantics === "expression" ? ON : off("NOT_FORMULA"),
	};
}

/** An object without its undefined fields, so an optional field is absent rather than undefined. */
function defined<T extends object>(o: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
	// Only the undefined entries are dropped, so each kept value is of its own key's type.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as {
		[K in keyof T]?: Exclude<T[K], undefined>;
	};
}

/** A drill composed on fewer steps: a scope's, or the step before. */
const composedOn = (o: Opened, steps: Opened["drill"]["steps"]) =>
	composeDrill({
		model: o.x.rt.options.model,
		query: o.x.query,
		drill: { ...o.drill, steps },
		readable: readableFor(o.x),
		clock: clockOf(o.x),
	});

/** One scope's measures, read: the tile's measures on that scope's rows. */
async function scopeCells(o: Opened, set: WireQuery, scope: Scope): Promise<Cell[]> {
	const time = o.x.query.time;
	const steps = scopeSteps(o.drill.steps, scope);
	if (
		scope === "previous" &&
		(o.pinned.compare === undefined || time === undefined || steps.some((s) => "bucket" in s))
	)
		throw new EngineError(
			"DRILL_UNSUPPORTED",
			"This formula compares with the period before, which a time point of the chart has none of here.",
		);
	const query =
		scope === "previous" && time !== undefined && o.pinned.compare !== undefined
			? { ...set, time: { dimension: time.dimension, range: o.pinned.compare } }
			: composedOn(o, steps);
	const answer = await drillRead(o, measuresOnly(query));
	return query.measures.map((m) =>
		plainCell(answer.rows[0]?.[answer.columns.findIndex((c) => c.id === m.id)]),
	);
}

/**
 * Every line on the drill: its measures from the drill's own read, each calc worked out from
 * the scopes it reads (the tile's total, its time point, the period before), each read once.
 */
export async function linesOn(
	o: Opened,
	set: WireQuery,
	own: Answered,
	entry: string,
): Promise<Scoped> {
	const row = set.measures.map((m) => lineValue(own, m.id));
	const scopes = [...lineScopes(o.x.query, entry)];
	const read = await Promise.all(scopes.map((s) => scopeCells(o, set, s)));
	const refs = Object.fromEntries(scopes.map((s, i) => [s, read[i]]));
	const around = scopes.map((s, i): [Scope, Map<string, Cell>] => [
		s,
		scopedLines(o.x.query, { row: read[i] ?? [] }),
	]);
	return { row: scopedLines(o.x.query, { row, ...refs }), ...Object.fromEntries(around) };
}

/** Every line's value in each scope read: the drill's own rows, and each scope a formula reads. */
export type Scoped = { row: Map<string, Cell> } & Partial<Record<Scope, Map<string, Cell>>>;

/** The value of the step before, and whether its rows may be negative, when no read is needed. */
function knownParent(
	o: Opened,
	entry: string,
): { value: number; of: "parent" | "tile" } | undefined {
	if (o.foreign) return undefined;
	const depth = o.selections.length;
	if (depth === 1) {
		const total = o.pinned.totals?.[entry];
		return total === undefined ? undefined : { value: total, of: "tile" };
	}
	const before = numberOf(o.selections[depth - 2]?.clicked?.[entry]);
	return before === undefined ? undefined : { value: before, of: "parent" };
}

/**
 * The share of the step before (Rules, section 2): only for a line that adds up, never at the
 * root or a total, and only when no row can be negative. A count's rows cannot be, and its
 * parent is read from what was drawn; a sum's parent is read with its least row value, so a
 * parent of 50 made of 100 and -50 gives no 200% child.
 */
async function shareOf(
	o: Opened,
	set: WireQuery,
	line: LineSemantics,
	value: Cell,
): Promise<DrillSummary["share"]> {
	const part = numberOf(value);
	const entry = drillMeasure(set, o.drill) ?? "m1";
	if (!line.additive || part === undefined || part < 0) return undefined;
	if ((o.selections.at(-1)?.steps.length ?? 0) === 0) return undefined;
	const known = line.counted ? knownParent(o, entry) : undefined;
	const parent = known ?? (await readParent(o, set));
	if (parent === undefined || parent.value <= 0) return undefined;
	return { value: part / parent.value, of: parent.of };
}

/** The step before's value, read with a sum's least row value; none when a row may be negative. */
async function readParent(o: Opened, set: WireQuery) {
	const before = o.selections.slice(0, -1).flatMap((s) => s.steps);
	const { query, least } = parentQuery(o.x.rt.options.model, composedOn(o, before), o.drill);
	const answer = await drillRead(o, query);
	const entry = drillMeasure(set, o.drill) ?? "m1";
	if (least !== undefined && (numberOf(lineValue(answer, least)) ?? -1) < 0) return undefined;
	const value = numberOf(lineValue(answer, entry));
	const of: "parent" | "tile" = before.length === 0 ? "tile" : "parent";
	return value === undefined ? undefined : { value, of };
}

/** The label of the field a line counts only where set ("Hours"). */
function operandLabel(o: Opened, line: LineSemantics): string | undefined {
	if (line.value === undefined || line.semantics !== "non-null") return undefined;
	const [column] = resultColumns(o.x.rt.options.model, {
		...o.x.query,
		dimensions: [{ id: "d1", member: line.value }],
	});
	return column?.label;
}

export type Summed = { summary: DrillSummary; own: Answered; scoped: Scoped };

/**
 * A drill's numbers, kept apart: its line's value now and how many rows are behind it (one
 * read, by the drill's own count, never the mark), its value when the chart was drawn (only for
 * the viewer who drew it), its share of the step before, what it can show, and the receipt.
 */
export async function summarize(
	o: Opened,
	set: WireQuery,
	line: LineSemantics,
	offered: readonly DrillField[],
): Promise<Summed> {
	const { model } = o.x.rt.options;
	const entry = drillMeasure(set, o.drill) ?? "m1";
	const asked = summaryQuery(model, set, o.drill);
	const [own, can] = await Promise.all([drillRead(o, asked.query), abilities(o, line, offered)]);
	const scoped = await linesOn(o, set, own, entry);
	const value = scoped.row.get(entry) ?? null;
	const previous = o.selections.some((s) => s.previous === true);
	const range = previous ? o.pinned.compare : o.pinned.range;
	const optional = {
		clicked: o.foreign ? undefined : o.selections.at(-1)?.clicked?.[entry],
		itemCount: lineValue(own, asked.count),
		rows: asked.all === undefined ? undefined : lineValue(own, asked.all),
		operand: operandLabel(o, line),
		share: await shareOf(o, set, line, value),
		column: resultColumns(model, o.x.query).find((c) => c.id === entry),
		noun: model.sources[set.source]?.noun,
		range,
		previous: previous ? (true as const) : undefined,
		foreign: o.foreign ? (true as const) : undefined,
		omitted: o.omitted ? (true as const) : undefined,
	};
	const summary: DrillSummary = {
		value,
		semantics: line.semantics,
		can,
		offered: [...offered],
		receipt: own.receipt,
		...defined(optional),
	};
	return { summary, own, scoped };
}
