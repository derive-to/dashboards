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
import { EngineError } from "@derive-to/dashboards-core/engine";
import {
	composeDrill,
	drillMeasure,
	type LineSemantics,
	lineScopes,
	measuresOnly,
	type Scope,
	scopedLines,
	scopeSteps,
	summaryQuery,
	trendDimension,
} from "@derive-to/dashboards-core/internal";
import { clockOf, drillRead, mayRead, readableFor, recordsRefusal } from "./drill-access";
import type { Opened } from "./drill-open";
import { operandLabel, parentOf, shareFrom } from "./drill-share";
import { numberOf } from "./drill-totals";
import type { Answered } from "./execute";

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
const off = (code: DrillReason): DrillCan => ({
	ok: false,
	code,
	reason: DRILL_REASONS[code],
});

/**
 * Whether Items can list, for this reader: the line lists rows, the data layer serves them, and
 * the viewer may see them (`recordsRefusal`); a count of different values lists them by a field
 * the viewer may read. It answers what opening Items would: a reader told they open is not
 * then refused them, and one for whom they do not opens on another view.
 */
async function itemsCan(o: Opened, line: LineSemantics): Promise<DrillCan> {
	if (!line.items.ok) return line.items;
	const { source } = o.x.query;
	const reason = await recordsRefusal(o.scope, { request: o.x.request, source, asked: o.x.asked });
	if (reason !== undefined) return off(reason);
	const listedBy = line.semantics === "distinct" ? line.value : undefined;
	return listedBy === undefined || (await mayRead(o, listedBy)) ? ON : off("RECORDS_DENIED");
}

/** Whether Over time can draw: a time field the viewer may read. */
async function trendCan(o: Opened): Promise<DrillCan> {
	const time = trendDimension(o.x.rt.options.model, o.x.query);
	return time !== undefined && (await mayRead(o, time)) ? ON : off("NO_TIME");
}

/** Which views a drill can show, and why not; no statement runs. */
/** Whether the drilled line is a formula that reads the whole chart, its bucket or the period before. */
const aroundRow = (o: Opened) =>
	o.drill.measure !== undefined && lineScopes(o.x.query, o.drill.measure).size > 0;

export async function abilities(
	o: Opened,
	line: LineSemantics,
	offered: readonly DrillField[],
): Promise<DrillAbilities> {
	const [items, trend] = await Promise.all([itemsCan(o, line), trendCan(o)]);
	// A formula that reads around its row (a share of the whole, a change on the period before)
	// has no value per group of another field: it is explained, not split.
	const scoped = line.semantics === "expression" && aroundRow(o);
	return {
		breakdown: scoped ? off("FORMULA_SCOPED") : offered.length > 0 ? ON : off("NO_FIELD"),
		trend: scoped ? off("FORMULA_SCOPED") : trend,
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
export const composedOn = (o: Opened, steps: Opened["drill"]["steps"]) =>
	composeDrill({
		model: o.x.rt.options.model,
		query: o.x.query,
		drill: { ...o.drill, steps },
		readable: readableFor(o.x),
		clock: clockOf(o.x),
	});

function scopeQuery(o: Opened, set: WireQuery, scope: Scope): WireQuery {
	const steps = scopeSteps(o.drill.steps, scope);
	if (scope !== "previous") return composedOn(o, steps);
	const { time } = o.x.query;
	const range = o.pinned.compare;
	if (!time || !range || steps.some((s) => "bucket" in s))
		throw new EngineError(
			"DRILL_UNSUPPORTED",
			"This formula compares with the period before, which a time point of the chart has none of here.",
		);
	// A clicked group may have no prior row. Preserve one fixed dimension so a missing
	// group stays absent; a count across the whole period still has a row worth zero.
	const member = steps.find((s) => "group" in s)?.group[0]?.member;
	return {
		...set,
		time: { dimension: time.dimension, range },
		...(member === undefined ? {} : { dimensions: [{ id: "d1", member }] }),
	};
}

/** One scope's measures, read: the tile's measures on that scope's rows. */
async function scopeCells(o: Opened, set: WireQuery, scope: Scope): Promise<Cell[] | undefined> {
	if (scope === "previous" && o.x.query.time?.compare === undefined) return undefined;
	const query = measuresOnly(scopeQuery(o, set, scope));
	const answer = await drillRead(o, query);
	if (answer.rows.length === 0) return undefined;
	return query.measures.map((m) => lineValue(answer, m.id));
}

/**
 * Every line on the drill: its measures from the drill's own read, each calc worked out from
 * the scopes it reads (the tile's total, its time point, the period before), each read once.
 */
async function linesOn(o: Opened, set: WireQuery, own: Answered, entry: string): Promise<Scoped> {
	const row = set.measures.map((m) => lineValue(own, m.id));
	const scopes = [...lineScopes(o.x.query, entry)];
	const refs = await Promise.all(
		scopes.map(async (scope) => [scope, await scopeCells(o, set, scope)] as const),
	);
	const around = refs.flatMap(([scope, cells]) =>
		cells === undefined ? [] : [[scope, scopedLines(o.x.query, { row: cells })] as const],
	);
	return {
		row: scopedLines(o.x.query, { row, ...Object.fromEntries(refs) }),
		...Object.fromEntries(around),
	};
}

/** Every line's value in each scope read: the drill's own rows, and each scope a formula reads. */
type Scoped = { row: Map<string, Cell> } & Partial<Record<Scope, Map<string, Cell>>>;

/** A summary's optional parts: the clicked value, the share, the period and the notes a link carries. */
function readOptional(
	o: Opened,
	at: { set: WireQuery; line: LineSemantics; value: Cell; entry: string },
) {
	const { model } = o.x.rt.options;
	const previous = o.selections.some((s) => s.previous === true);
	const flag = (on: boolean) => (on ? (true as const) : undefined);
	return {
		clicked: o.foreign ? undefined : o.selections.at(-1)?.clicked?.[at.entry],
		operand: operandLabel(o, at.line),
		column: resultColumns(model, o.x.query).find((c) => c.id === at.entry),
		noun: model.sources[at.set.source]?.noun,
		range: previous ? o.pinned.compare : o.pinned.range,
		followingRange: previous ? o.pinned.range : undefined,
		counted: flag(at.line.counted),
		conditional: flag(at.line.conditional === true),
		previous: flag(previous),
		foreign: flag(o.foreign),
		omitted: flag(o.omitted),
	};
}

/** Whether a drill holds no row its viewer can see: its own count is zero, or not counted. */
export const holdsNoRows = (summary: DrillSummary) =>
	summary.itemCount === null || numberOf(summary.itemCount) === 0;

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
	// The step before is read beside the drill's own value, not after it.
	const [own, can, parent] = await Promise.all([
		drillRead(o, asked.query),
		abilities(o, line, offered),
		parentOf(o, set, line),
	]);
	const scoped = await linesOn(o, set, own, entry);
	const value = scoped.row.get(entry) ?? null;
	const optional = {
		...readOptional(o, { set, line, value, entry }),
		share: shareFrom(value, parent),
		itemCount: lineValue(own, asked.count),
		rows: asked.all === undefined ? undefined : lineValue(own, asked.all),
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
