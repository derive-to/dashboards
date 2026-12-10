import {
	type AnswerDrill,
	type ClosedRow,
	DRILL_REASONS,
	type DrillOrigin,
	isMark,
	MAX_DRILL_ROWS,
	type PinnedExecution,
	type Principal,
	roleOf,
	type SealedAnswer,
	type Selection,
	type WireQuery,
	wholeAnswer,
} from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";
import { type Drawn, lineSemantics, rowSelection } from "@derive-to/dashboards-core/internal";
import { pinnedSchema, selectionSchema } from "@derive-to/dashboards-core/schema";
import { type Asked, keptFromFields } from "./authorize";
import { base64url, seal, unseal } from "./cursor-seal";
import { modelDrills, recordsRefusal } from "./drill-access";
import { fingerprint, pathDigest, revisionOf } from "./drill-identity";
import { warnSecret } from "./drill-secret";
import type { Answered, Runtime } from "./execute";
import { scopeKeyOf } from "./scope";

// A drill's parts are made by the server from the answer it drew and sealed to the viewer's
// tenant and the drill's origin: the execution (its pinned range, calendar, version, who drew
// it), each answer once (its rows as drawn, so a click names a row), and each step of a path.
// A client never writes a filter, a value or a time window, and a link keeps meaning what was
// seen. Who drew a part travels inside it as a fingerprint of their access, never readable.

/** Who asked and where the drill starts: what every sealed part is bound to. */
export type DrillScope = { rt: Runtime; principal: Principal; origin: DrillOrigin };

type Purpose = "selection" | "execution" | "answer";

const bindingOf = (scope: DrillScope, purpose: Purpose) => ({
	purpose,
	principal: scope.principal,
	on: scope.origin,
});

/** An answer as a drill seals it: what a row's selection is read from, and where it was drawn. */
type SealedDrawn = {
	drawn: Drawn;
	exec: string;
	parent: string;
	previous?: true;
};

/** A column as a selection reads it: its id, member and grain only. */
const slim = (c: Drawn["columns"][number]): Drawn["columns"][number] => ({
	id: c.id,
	...(c.role === undefined ? {} : { role: c.role }),
	label: "",
	type: c.type,
	...(c.member === undefined ? {} : { member: c.member }),
	...(c.grain === undefined ? {} : { grain: c.grain }),
});

/** What a drawn answer's rows open to, and why the others do not. */
function closedRows(drawn: Drawn): ClosedRow[] {
	return drawn.rows.flatMap((row, i): ClosedRow[] => {
		if (i >= MAX_DRILL_ROWS) return [];
		const picked = rowSelection(drawn, row);
		return "refused" in picked
			? [{ row: i, code: picked.refused, reason: DRILL_REASONS[picked.refused] }]
			: [];
	});
}

/** One answer sealed once, under an execution and a path, with the rows that do not open. */
export async function sealAnswer(
	scope: DrillScope,
	drawn: Drawn,
	at: { exec: string; parent: string; previous?: true },
): Promise<SealedAnswer> {
	const kept: Drawn = {
		...drawn,
		columns: drawn.columns.map((c) => slim(c)),
		rows: drawn.rows.slice(0, MAX_DRILL_ROWS),
	};
	const body: SealedDrawn = { drawn: kept, ...at };
	const answer = await seal(
		await scope.rt.cursorKey,
		JSON.stringify(body),
		bindingOf(scope, "answer"),
	);
	const closed = closedRows(drawn);
	return { answer, ...(closed.length === 0 ? {} : { closed }) };
}

/** An answer as drawn, for a selection per row. */
export function drawnOf(
	answer: Answered,
	rows: Answered["rows"],
	range: { from: string; to: string } | undefined,
	extra: Pick<Drawn, "limited" | "search">,
): Drawn {
	return {
		columns: answer.columns,
		rows,
		calendar: answer.receipt.calendar,
		...(range === undefined ? {} : { range }),
		...(answer.cuts === undefined ? {} : { cuts: answer.cuts }),
		...(answer.status === "truncated" ? { truncated: true } : {}),
		...extra,
	};
}

/** Warns once that drill links, executions and cursors break across instances and restarts without a `secret`. */

const randomId = () => base64url(crypto.getRandomValues(new Uint8Array(12)));

/** Whether an answer drills: drilling is on, a person asks, and its source is not kept out. */
export const drillsHere = (scope: Pick<DrillScope, "rt" | "principal">, query: WireQuery) =>
	scope.rt.options.drill !== false &&
	scope.principal.channel === "user" &&
	modelDrills(scope.rt.options.model, query);

/** What the drill pins when the answer is drawn: its range, instant, calendar, version and who drew it. */
async function pinnedFor(
	scope: DrillScope,
	answer: Answered,
	at: { query: WireQuery; version?: number; now?: Date },
): Promise<PinnedExecution> {
	const { compare } = answer;
	return {
		id: randomId(),
		by: await fingerprint(scope.rt, scope.principal),
		revision: await revisionOf(at.query),
		context: scopeKeyOf(scope.principal),
		...(answer.receipt.range === undefined ? {} : { range: answer.receipt.range }),
		...(compare === undefined ? {} : { compare: compare.range }),
		calendar: answer.receipt.calendar,
		...(at.version === undefined ? {} : { version: at.version }),
		...(at.now === undefined ? {} : { now: at.now.toISOString() }),
	};
}

/**
 * The lines of an answer whose rows do not open for this reader, said with the answer itself
 * so nobody is offered rows and then refused them: a line that lists none, every line where the
 * source's rows are refused (`recordsRefusal`), and a count of different values where either
 * rule keeps the reader from the field its values are listed by. No statement is read for it.
 * A tile's reader is asked only what reading its rows would ask them: nothing of the host's
 * `can` unless it asks on every read.
 */
async function linesWithoutItems(
	scope: DrillScope,
	at: { query: WireQuery; request: Request; asked?: Asked | undefined },
) {
	const { query } = at;
	const { options } = scope.rt;
	const lines = [...query.measures, ...(query.calc ?? [])].map(({ id }) => ({
		id,
		line: lineSemantics(options.model, query, { steps: [], measure: id }),
	}));
	const listed = lines.filter(({ line }) => line.items.ok);
	const every = lines.map(({ id }) => id);
	if (listed.length === 0) return every;
	if ((await recordsRefusal(scope, { ...at, source: query.source })) !== undefined) return every;
	const kept = await Promise.all(
		listed.map(({ line }) => {
			const listedBy = line.semantics === "distinct" ? line.value : undefined;
			if (listedBy === undefined) return Promise.resolve(false);
			const read = { source: query.source, fields: [listedBy] };
			return keptFromFields(options, scope.principal, read, at.asked);
		}),
	);
	const open = new Set(listed.filter((_line, i) => kept[i] !== true).map(({ id }) => id));
	return every.filter((id) => !open.has(id));
}

/**
 * What a client drills an answer with: its execution (range, comparison range, calendar,
 * version, who drew it) and the answer sealed once (and the comparison
 * period's). None for a viewer who is not signed in: a public link never drills.
 */
export async function issueDrill(
	scope: DrillScope,
	answer: Answered,
	at: {
		query: WireQuery;
		request: Request;
		series?: boolean;
		version?: number;
		now?: Date;
		/** What the host has answered in this request, so it is asked about each member once. */
		asked?: Asked;
	},
): Promise<AnswerDrill | undefined> {
	if (!drillsHere(scope, at.query)) return undefined;
	warnSecret(scope.rt);
	const { compare } = answer;
	const pinned = await pinnedFor(scope, answer, at);
	const root = await pathDigest([]);
	const own = { limited: at.query.limit !== undefined && at.query.other === true };
	const [execution, sealed, previous, series, withoutItems, wholes] = await Promise.all([
		seal(await scope.rt.cursorKey, JSON.stringify(pinned), bindingOf(scope, "execution")),
		sealAnswer(scope, drawnOf(answer, answer.rows, answer.receipt.range, own), {
			exec: pinned.id,
			parent: root,
		}),
		compare === undefined
			? undefined
			: sealAnswer(scope, drawnOf(answer, compare.rows, compare.range, own), {
					exec: pinned.id,
					parent: root,
					previous: true,
				}),
		at.series === true ? sealSeries(scope, answer, { exec: pinned.id, parent: root }) : undefined,
		linesWithoutItems(scope, at),
		sealWholes(scope, answer, { exec: pinned.id, parent: root, own }),
	]);
	const cut = capped(answer);
	return {
		execution,
		...(withoutItems.length > 0 ? { withoutItems } : {}),
		...sealed,
		...(series === undefined ? {} : { series }),
		...(previous === undefined ? {} : { previous }),
		...wholes,
		...(cut ? { code: "ROW_CAP" as const, reason: DRILL_REASONS.ROW_CAP } : {}),
	};
}

const capped = (answer: Answered) =>
	[answer.rows, answer.whole?.rows ?? []].some((rows) => rows.length > MAX_DRILL_ROWS);

/** A split line's groups over the period, without claiming a bucket value as the group's total. */
async function sealSeries(
	scope: DrillScope,
	answer: Answered,
	at: { exec: string; parent: string },
) {
	if (answer.whole !== undefined || !answer.columns.some((c) => roleOf(c) === "time")) return;
	const fields = answer.columns.flatMap((c, i) => (roleOf(c) === "dimension" ? [{ c, i }] : []));
	if (fields.length === 0) return;
	const groups = new Map<string, { cells: Drawn["rows"][number]; first: number }>();
	for (const [first, row] of answer.rows.slice(0, MAX_DRILL_ROWS).entries()) {
		const cells = fields.map(({ i }) => row[i] ?? null);
		if (cells.some((cell) => isMark(cell))) continue;
		const key = JSON.stringify(cells);
		if (!groups.has(key)) groups.set(key, { cells, first });
	}
	const kept = [...groups.values()];
	if (kept.length === 0) return;
	const drawn = {
		columns: fields.map(({ c }) => c),
		rows: kept.map((g) => g.cells),
		calendar: answer.receipt.calendar,
	};
	return { ...(await sealAnswer(scope, drawn, at)), first: kept.map((g) => g.first) };
}

/**
 * An answer's whole and its comparison's whole (`time.whole`), each sealed under the same
 * execution as the answer, in the whole's columns: the answer's without the time column. A
 * whole row's selection has no time step, so it opens its groups over the pinned range, or
 * the comparison's: the rows its row in the answer without the grain opens.
 */
async function sealWholes(
	scope: DrillScope,
	answer: Answered,
	at: { exec: string; parent: string; own: Pick<Drawn, "limited"> },
): Promise<Pick<AnswerDrill, "whole" | "previousWhole">> {
	const { compare } = answer;
	const now = wholeAnswer(answer);
	const before =
		compare === undefined
			? undefined
			: wholeAnswer({ columns: answer.columns, whole: compare.whole });
	const drawn = (whole: { columns: Drawn["columns"]; rows: Drawn["rows"] }, range?: Range) => ({
		...drawnOf(answer, whole.rows, range, at.own),
		columns: whole.columns,
	});
	const place = { exec: at.exec, parent: at.parent };
	const [whole, previousWhole] = await Promise.all([
		now === undefined ? undefined : sealAnswer(scope, drawn(now, answer.receipt.range), place),
		before === undefined || compare === undefined
			? undefined
			: sealAnswer(scope, drawn(before, compare.range), { ...place, previous: true }),
	]);
	return {
		...(whole === undefined ? {} : { whole }),
		...(previousWhole === undefined ? {} : { previousWhole }),
	};
}

type Range = { from: string; to: string };

const invalid = () =>
	new EngineError(
		"SELECTION_INVALID",
		"This link's drill is out of date: open it again from the chart.",
	);

/** A sealed text opened; refused when it does not open. */
async function opened(scope: DrillScope, sealed: string, purpose: Purpose): Promise<unknown> {
	const text = await unseal(await scope.rt.cursorKey, sealed, bindingOf(scope, purpose));
	if (text === undefined) throw invalid();
	return JSON.parse(text) as unknown;
}

export async function openSelection(scope: DrillScope, sealed: string): Promise<Selection> {
	const parsed = selectionSchema.safeParse(await opened(scope, sealed, "selection"));
	if (!parsed.success) throw invalid();
	return parsed.data;
}

export async function openExecution(scope: DrillScope, sealed: string): Promise<PinnedExecution> {
	const parsed = pinnedSchema.safeParse(await opened(scope, sealed, "execution"));
	if (!parsed.success) throw invalid();
	return parsed.data;
}

/** A selection sealed on its own, as a normalized path carries it. */
export async function sealSelection(scope: DrillScope, selection: Selection): Promise<string> {
	return seal(await scope.rt.cursorKey, JSON.stringify(selection), bindingOf(scope, "selection"));
}

/** Whether a path entry names a row of a sealed answer (`<answer>#<row>`) rather than a selection. */
export const isRowRef = (entry: string) => entry.includes("#");

/**
 * The selection of one row of a sealed answer: read from the answer as it was drawn, bound to
 * its execution and the steps it was drawn under. Refused when the row does not open.
 */
export async function openRow(scope: DrillScope, entry: string): Promise<Selection> {
	const [token = "", place = ""] = entry.split("#");
	const previous = place.startsWith("p");
	const row = Number(previous ? place.slice(1) : place);
	// The answer was sealed by this server from its own `SealedDrawn`; its schema is ours.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	const body = (await opened(scope, token, "answer")) as SealedDrawn;
	if (previous !== (body.previous === true)) throw invalid();
	const cells = body.drawn.rows[row];
	const picked = cells === undefined ? undefined : rowSelection(body.drawn, cells);
	if (picked === undefined) throw invalid();
	if ("refused" in picked)
		throw new EngineError("DRILL_UNSUPPORTED", DRILL_REASONS[picked.refused]);
	return {
		...picked.selection,
		exec: body.exec,
		parent: body.parent,
		...(previous ? { previous: true as const } : {}),
	};
}
