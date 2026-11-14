import {
	type AnswerDrill,
	type DrillOrigin,
	type PinnedExecution,
	type Principal,
	parseTextTime,
	type Result,
	rowSelection,
	type Selection,
} from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";
import { pinnedSchema, selectionSchema } from "@derive-to/dashboards-core/schema";
import { seal, unseal } from "./cursor-seal";
import type { Runtime } from "./execute";

// A drill's selections and execution are made by the server from the answer it drew, and sealed
// to the viewer's tenant and the drill's origin: a click sends one back as it came, so a client
// never writes a filter, a value or a time window, and a link keeps meaning what was seen.

/** An answer drills only when it is small enough to seal a selection for every row. */
const MAX_SELECTIONS = 1000;

/** Who asked and where the drill starts: what every sealed part is bound to. */
export type DrillScope = { rt: Runtime; principal: Principal; origin: DrillOrigin };

const bindingOf = (scope: DrillScope, purpose: "selection" | "execution") => ({
	purpose,
	principal: scope.principal,
	on: scope.origin,
});

/** The instants of a resolved range, to cut a time point's window to it. */
function spanOf(range: { from: string; to: string } | undefined) {
	const from = range === undefined ? undefined : parseTextTime(range.from);
	const to = range === undefined ? undefined : parseTextTime(range.to);
	return from === undefined || to === undefined ? {} : { span: { from, to } };
}

type Rows = Result["rows"];

/**
 * A selection sealed for each of the first rows of an answer (all of them, up to
 * `MAX_SELECTIONS`), or null for a row that does not drill. `previous` marks the comparison
 * period's rows, read in that period's window.
 */
async function sealRows(
	scope: DrillScope,
	result: Result,
	rows: { rows: Rows; range: { from: string; to: string } | undefined; previous?: true },
): Promise<(string | null)[]> {
	const key = await scope.rt.cursorKey;
	const drawn = {
		columns: result.columns,
		rows: rows.rows,
		calendar: result.receipt.calendar,
		...spanOf(rows.range),
	};
	return Promise.all(
		rows.rows.map((row, i) => {
			const selection = i < MAX_SELECTIONS ? rowSelection(drawn, row) : undefined;
			if (selection === undefined) return Promise.resolve(null);
			const sealed = rows.previous === true ? { ...selection, previous: true as const } : selection;
			return seal(key, JSON.stringify(sealed), bindingOf(scope, "selection"));
		}),
	);
}

/** A selection sealed for each row of an answer, or null for a row that does not drill. */
export const sealSelections = (scope: DrillScope, result: Result) =>
	sealRows(scope, result, { rows: result.rows, range: result.receipt.range });

/**
 * What a client drills an answer with: its execution (range, comparison range, calendar,
 * version) and a selection per row (and per row of the comparison period), sealed. None for a
 * viewer who is not signed in: a public link never drills. Past `MAX_SELECTIONS` rows, the rest
 * have none, and `reason` says why.
 */
export async function issueDrill(
	scope: DrillScope,
	result: Result,
	version?: number,
): Promise<AnswerDrill | undefined> {
	if (scope.rt.options.drill !== true || scope.principal.channel !== "user") return undefined;
	const compare = result.compare;
	const pinned: PinnedExecution = {
		...(result.receipt.range === undefined ? {} : { range: result.receipt.range }),
		...(compare === undefined ? {} : { compare: compare.range }),
		calendar: result.receipt.calendar,
		...(version === undefined ? {} : { version }),
	};
	const key = await scope.rt.cursorKey;
	const [execution, selections, previous] = await Promise.all([
		seal(key, JSON.stringify(pinned), bindingOf(scope, "execution")),
		sealSelections(scope, result),
		compare === undefined
			? undefined
			: sealRows(scope, result, { rows: compare.rows, range: compare.range, previous: true }),
	]);
	const cut = result.rows.length > MAX_SELECTIONS;
	return {
		execution,
		selections,
		...(previous === undefined ? {} : { previous }),
		...(cut
			? {
					reason: `Only the first ${String(MAX_SELECTIONS)} rows open; narrow the filters to open the rest.`,
				}
			: {}),
	};
}

const invalid = (what: string) =>
	new EngineError(
		"SELECTION_INVALID",
		`The drill's ${what} is not one this view gave: open it again from the chart.`,
	);

/** A sealed text opened and checked against its schema; refused when it does not open. */
async function opened<T>(
	scope: DrillScope,
	sealed: string,
	purpose: "selection" | "execution",
	parse: (v: unknown) => T | undefined,
): Promise<T> {
	const text = await unseal(await scope.rt.cursorKey, sealed, bindingOf(scope, purpose));
	const value = parse(text === undefined ? undefined : (JSON.parse(text) as unknown));
	if (value === undefined) throw invalid(purpose);
	return value;
}

export const openSelection = (scope: DrillScope, sealed: string): Promise<Selection> =>
	opened(scope, sealed, "selection", (v) => {
		const parsed = selectionSchema.safeParse(v);
		return parsed.success ? parsed.data : undefined;
	});

export const openExecution = (scope: DrillScope, sealed: string): Promise<PinnedExecution> =>
	opened(scope, sealed, "execution", (v) => {
		const parsed = pinnedSchema.safeParse(v);
		return parsed.success ? parsed.data : undefined;
	});
