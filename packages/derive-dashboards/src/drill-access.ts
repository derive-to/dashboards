import {
	type DrillField,
	isSensitive,
	parseMemberId,
	queryClosure,
	recordOrder,
	resolveDimension,
	resultColumns,
	shownAsMember,
	type WireQuery,
} from "@derive-to/dashboards-core";
import {
	type DrillClock,
	drillOwner,
	lineFilter,
	offeredMembers,
	pathFields,
	type Readable,
	stepMembers,
} from "@derive-to/dashboards-core/internal";
import { type Asked, keptFrom, keptFromKey, mayView, ownersOf } from "./authorize";
import type { Opened } from "./drill-open";
import type { DrillScope } from "./drill-seal";
import { type Answered, bind, DEFAULT_QUANTUM, type Execution, execute } from "./execute";
import { allows } from "./grant";
import { HttpError } from "./http";
import type { NamesRead } from "./labels";
import { servesRecords } from "./reading";

// Who may read what in a drill (Rules, section 4). A drill reads more than its tile showed: a
// field to break down by, a time field to draw over, the columns of its items. Every member a
// drill's query reads that its tile did not already show needs `view` on that member, as a free
// query's members do; a drill of a free query checks every member it reads. A drill's own
// fields (`dd_...`) are checked as the host's member they stand for (`drillOwner`), and a field
// through a join as the joined source's own member, so the host is asked only about members it
// declared, by the id a grant names.

/**
 * Which fields this viewer may see in a drill, beyond the model's own rule: core never offers or
 * steps on a hidden or sensitive field, for anyone (Rules, section 6), and the host's `can` is
 * asked field by field (`mayRead`), so nothing more is kept back here.
 */
export const readableFor =
	(_x: Execution): Readable =>
	() =>
		true;

/** The clock the engine resolves ranges by, so a drill's window matches the tile's. */
export const clockOf = (x: Execution): DrillClock => ({
	now: x.now,
	calendar: x.calendar,
	quantumSeconds: x.rt.options.cache?.quantum ?? DEFAULT_QUANTUM,
});

/** The same execution, running another query. */
export const running = (x: Execution, query: WireQuery): Execution => ({ ...x, query });

/** The members a tile showed, which its drill reads freely: its groups, its time when it draws by it, its measures. */
function disclosed(o: Opened): Set<string> {
	if (o.scope.origin.kind === "query") return new Set();
	const q = o.x.query;
	return new Set([
		...(q.dimensions ?? []).map((d) => d.member),
		...(q.time?.grain === undefined ? [] : [q.time.dimension]),
		...q.measures.map((m) => m.measure),
	]);
}

/**
 * Whether the viewer may read a member on its own: `view` on the member of the host's model
 * that answers for it (`drillOwner`), asked once per request. A field that needs no owner (a
 * drill's row count) is read by whoever reads the source.
 */
export async function mayRead(o: Opened, member: string): Promise<boolean> {
	if (disclosed(o).has(member)) return true;
	const { principal } = o.scope;
	if (principal.channel !== "user") return false;
	const { options } = o.x.rt;
	const answers = await Promise.all(
		ownersOf(options, [member]).map((id) =>
			mayView(options, principal.viewer, { kind: "member", id }, o.x.asked),
		),
	);
	return answers.every(Boolean);
}

/** The host's members a query reads, as the host names them. */
function membersOf(o: Opened, query: WireQuery): Set<string> {
	const { model } = o.x.rt.options;
	const closure = queryClosure(model, query);
	return new Set(closure.members.flatMap((m) => drillOwner(model, m) ?? []));
}

/**
 * The members a drill's query reads that its tile's own query did not, with the members the
 * drill uses on purpose (its steps, the field it breaks down or draws by, the columns it lists)
 * even when the tile filtered on them: a filter is not a field the tile showed.
 */
function addedMembers(o: Opened, query: WireQuery, used: readonly string[]): string[] {
	const tile = membersOf(o, o.x.query);
	const steps = o.drill.steps.flatMap((s) => stepMembers(s));
	const read = [...membersOf(o, query)].filter((m) => !tile.has(m));
	return [...new Set([...read, ...steps, ...used])];
}

/** The name of the member a refusal is about, as the host's model has it. */
const namedBy = (o: Opened, member: string) => drillOwner(o.x.rt.options.model, member) ?? member;

/** The first member a drill's query adds that this viewer may not read, if any. */
async function refusedMember(
	o: Opened,
	query: WireQuery,
	used: readonly string[] = [],
): Promise<string | undefined> {
	const members = addedMembers(o, query, used);
	const answers = await Promise.all(members.map((m) => mayRead(o, m)));
	return members.find((_m, i) => answers[i] !== true);
}

/** Refused unless the viewer may read every member the drill adds to what the tile showed. */
async function authorize(o: Opened, query: WireQuery, used: readonly string[] = []): Promise<void> {
	const refused = await refusedMember(o, query, used);
	if (refused !== undefined)
		throw new HttpError(403, "FORBIDDEN", `You cannot read the member "${namedBy(o, refused)}".`);
}

/** A drill's query, authorized for this viewer and run under the drill's execution. */
export async function drillRead(
	o: Opened,
	query: WireQuery,
	used: readonly string[] = [],
): Promise<Answered> {
	await authorize(o, query, used);
	return execute(running(o.x, query));
}

/**
 * Every check `drillRead` makes of a query, without reading it: what the drill adds to its tile
 * (`authorize`), and the two rules every read passes (`bind`). For a page that shows what a
 * query would tell without running it again: a ratio's Items mark each row that its numerator
 * counts, on every page, so every page passes what counting the numerator passes.
 */
export async function drillAdmits(o: Opened, query: WireQuery): Promise<void> {
	await authorize(o, query);
	await bind(running(o.x, query));
}

/**
 * How a drill reads the names of a field shown as another: under its own viewer and lock, as
 * its tile's names are read.
 */
export const namesRead = (o: Opened): NamesRead => ({
	run: (query) => execute(running(o.x, query)),
	mayRead: async (member) =>
		!(await keptFrom(o.x.rt.options, o.scope.principal, [member], o.x.asked)),
});

/** A record field discloses its display name as well as its stored value. */
async function mayReadColumn(o: Opened, source: string, member: string) {
	if (!(await mayRead(o, member))) return false;
	const model = o.x.rt.options.model;
	const shown = shownAsMember(model, source, member);
	if (shown === undefined) return true;
	const resolved = resolveDimension(model, source, shown);
	const ref = parseMemberId(shown);
	if (!resolved || !ref || isSensitive(model, resolved.source, ref.name)) return false;
	if (disclosed(o).has(member)) return true;
	const principal = o.scope.principal;
	if (
		resolved.source !== source &&
		(principal.channel !== "user" ||
			!(await allows(o.x.rt.options.access, principal.viewer, "view", {
				kind: "source",
				id: resolved.source,
			})))
	)
		return false;
	return mayRead(o, `${resolved.source}.${ref.name}`);
}

/** The columns of a records read this viewer may see: each a member the tile showed or one they may read. */
export async function readableColumns(o: Opened, source: string, names: readonly string[]) {
	const answers = await Promise.all(names.map((n) => mayReadColumn(o, source, `${source}.${n}`)));
	return names.filter((_n, i) => answers[i] === true);
}

/** Whether this viewer may see a source's rows as items: `view` on its records. */
export function mayList(scope: DrillScope, source: string): Promise<boolean> {
	const { principal } = scope;
	if (principal.channel !== "user") return Promise.resolve(false);
	return allows(scope.rt.options.access, principal.viewer, "view", { kind: "records", source });
}

/**
 * The same source and viewer check for the tile action and the drill it opens: the source's
 * connection serves rows, the viewer may list them, and neither rule keeps the viewer from what
 * the rows are ordered by: the source's key (a key column however it was marked, and the
 * members that show it) and the fields of its own order (`recordOrder`). So what it answers is
 * what reading the rows would: a viewer told the rows open is not then refused them.
 */
export async function recordsRefusal(
	scope: DrillScope,
	at: { request: Request; source: string; asked?: Asked | undefined },
) {
	const { options } = scope.rt;
	const { source, asked } = at;
	if (!servesRecords({ options, request: at.request, source })) return "RECORDS_UNAVAILABLE";
	if (!(await mayList(scope, source))) return "RECORDS_DENIED";
	if (await keptFromKey(options, scope.principal, source, asked)) return "RECORDS_DENIED";
	const order = recordOrder(options.model, source).map(([name]) => `${source}.${name}`);
	return (await keptFrom(options, scope.principal, order, asked)) ? "RECORDS_DENIED" : undefined;
}

/** Label the offered dimensions in the same context as the result columns. */
export function labelledFields(o: Opened, kept: string[]) {
	const model = o.x.rt.options.model;
	// Labelled together, so two fields through one join read apart ("Assignee name", "Assignee team").
	const dimensions = kept.map((member, i) => ({ id: `d${i + 1}` as const, member }));
	const columns = resultColumns(model, { ...o.x.query, dimensions });
	return kept.map((id, i) => ({
		id,
		label: columns.find((c) => c.id === `d${i + 1}`)?.label ?? id,
	}));
}

/** A comparison reads all measures. A single-measure breakdown also excludes fields fixed by that line. */
export function offeredIds(o: Opened, set?: WireQuery): string[] {
	const model = o.x.rt.options.model;
	const where = set && lineFilter(model, set, o.drill, { operand: false });
	return offeredMembers(
		model,
		o.x.query,
		{ ...pathFields(o.drill.steps), where },
		readableFor(o.x),
	);
}

export async function readableIds(o: Opened, ids: readonly string[]): Promise<string[]> {
	const allowed = await Promise.all(ids.map((id) => mayRead(o, id)));
	return ids.filter((_id, i) => allowed[i] === true);
}

/**
 * The fields Breakdown offers this viewer at this step, each labelled as a column of the tile
 * would read it: the model's preferred and small-valued fields the tile, the path and the line's
 * own measure do not fix, the field an Other was cut on first, each one the viewer may read.
 */
export async function offeredFields(o: Opened, set: WireQuery): Promise<DrillField[]> {
	return labelledFields(o, await readableIds(o, offeredIds(o, set)));
}
