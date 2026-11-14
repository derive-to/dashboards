import {
	type AnswerDrill,
	type ClosedRow,
	canonical,
	DRILL_REASONS,
	type DrillOrigin,
	type DrillStep,
	type PinnedExecution,
	type Principal,
	parseTextTime,
	principalTenant,
	type ResultColumn,
	type SealedAnswer,
	type Selection,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { type Drawn, EngineError, rowSelection } from "@derive-to/dashboards-core/engine";
import { pinnedSchema, selectionSchema } from "@derive-to/dashboards-core/schema";
import { sha256 } from "./cache";
import { base64url, mac, seal, unseal } from "./cursor-seal";
import { additiveTotals } from "./drill-totals";
import type { Answered, Runtime } from "./execute";

// A drill's parts are made by the server from the answer it drew and sealed to the viewer's
// tenant and the drill's origin: the execution (its pinned range, calendar, version, who drew
// it), each answer once (its rows as drawn, so a click names a row), and each step of a path.
// A client never writes a filter, a value or a time window, and a link keeps meaning what was
// seen. Who drew a part travels inside it as a fingerprint of their access, never readable.

/** An answer drills only when it is small enough to read row by row. */
const MAX_SELECTIONS = 1000;

/** Who asked and where the drill starts: what every sealed part is bound to. */
export type DrillScope = { rt: Runtime; principal: Principal; origin: DrillOrigin };

type Purpose = "selection" | "execution" | "answer";

const bindingOf = (scope: DrillScope, purpose: Purpose) => ({
	purpose,
	principal: scope.principal,
	on: scope.origin,
});

/**
 * The fingerprint of a viewer's access: an HMAC under the server's key of who they are and
 * what decides what they may see (tenant, id, roles, attributes, the person an agent acts for).
 * Two requests with the same fingerprint see the same rows; it reveals nothing about either.
 */
export async function fingerprint(rt: Runtime, principal: Principal): Promise<string> {
	const viewer = principal.channel === "user" ? principal.viewer : undefined;
	const who = {
		tenant: principalTenant(principal),
		channel: principal.channel,
		id: viewer?.id ?? null,
		agent: viewer?.agent?.for ?? null,
		roles: [...(viewer?.roles ?? [])].toSorted(),
		attributes: viewer?.attributes ?? {},
	};
	return mac(await rt.macKey, canonical(who));
}

/** The tile's composed query as drawn, as a digest: a draft or a version that changed it is stale. */
export const revisionOf = async (query: WireQuery): Promise<string> =>
	(await sha256(canonical(query))).slice(0, 32);

/** A path's steps as a digest: what a selection drawn under them is bound to. */
export const pathDigest = async (steps: readonly DrillStep[]): Promise<string> =>
	(await sha256(canonical(steps))).slice(0, 32);

/** The instants of a resolved range, to cut a time point's window to it. */
function spanOf(range: { from: string; to: string } | undefined) {
	const from = range === undefined ? undefined : parseTextTime(range.from);
	const to = range === undefined ? undefined : parseTextTime(range.to);
	return from === undefined || to === undefined ? {} : { span: { from, to } };
}

/** An answer as a drill seals it: what a row's selection is read from, and where it was drawn. */
type SealedDrawn = {
	drawn: Drawn;
	exec: string;
	parent: string;
	previous?: true;
};

/** A column as a selection reads it: its id, member and grain only. */
const slim = (c: ResultColumn): ResultColumn => ({
	id: c.id,
	label: "",
	type: c.type,
	...(c.member === undefined ? {} : { member: c.member }),
	...(c.grain === undefined ? {} : { grain: c.grain }),
});

/** What a drawn answer's rows open to, and why the others do not. */
function closedRows(drawn: Drawn): ClosedRow[] {
	return drawn.rows.flatMap((row, i): ClosedRow[] => {
		if (i >= MAX_SELECTIONS) return [];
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
		rows: drawn.rows.slice(0, MAX_SELECTIONS),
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
		...spanOf(range),
		...(answer.cuts === undefined ? {} : { cuts: answer.cuts }),
		...(answer.status === "truncated" ? { truncated: true } : {}),
		...extra,
	};
}

/** Warns once that drill links, executions and cursors break across instances and restarts without a `secret`. */
function warnSecret(rt: Runtime): void {
	if (rt.options.secret !== undefined || rt.warned.secret) return;
	rt.warned.secret = true;
	// oxlint-disable-next-line no-console -- a setup warning for the developer, once per server
	console.warn(
		"derive-dashboards: no `secret` is set, so drill links and records cursors open only on this process until it restarts. Set one shared secret when more than one instance serves the app.",
	);
}

const randomId = () => base64url(crypto.getRandomValues(new Uint8Array(12)));

/**
 * What a client drills an answer with: its execution (range, comparison range, calendar,
 * version, the tile's totals, who drew it) and the answer sealed once (and the comparison
 * period's). None for a viewer who is not signed in: a public link never drills.
 */
export async function issueDrill(
	scope: DrillScope,
	answer: Answered,
	at: { query: WireQuery; version?: number },
): Promise<AnswerDrill | undefined> {
	if (scope.rt.options.drill !== true || scope.principal.channel !== "user") return undefined;
	warnSecret(scope.rt);
	const { compare } = answer;
	const totals = additiveTotals(scope.rt.options.model, at.query, answer);
	const pinned: PinnedExecution = {
		id: randomId(),
		by: await fingerprint(scope.rt, scope.principal),
		revision: await revisionOf(at.query),
		...(Object.keys(totals).length === 0 ? {} : { totals }),
		...(answer.receipt.range === undefined ? {} : { range: answer.receipt.range }),
		...(compare === undefined ? {} : { compare: compare.range }),
		calendar: answer.receipt.calendar,
		...(at.version === undefined ? {} : { version: at.version }),
	};
	const root = await pathDigest([]);
	const own = { limited: at.query.limit !== undefined && at.query.other === true };
	const [execution, sealed, previous] = await Promise.all([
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
	]);
	const cut = answer.rows.length > MAX_SELECTIONS;
	return {
		execution,
		...sealed,
		...(previous === undefined ? {} : { previous }),
		...(cut ? { reason: DRILL_REASONS.ROW_CAP } : {}),
	};
}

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
