import {
	type DrillField,
	isSensitive,
	type Model,
	parseMemberId,
	queryClosure,
	recordOrder,
	resolveDimension,
	resolveMeasure,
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
import {
	type Asked,
	askedOf,
	asksFor,
	fieldRead,
	keptFrom,
	keptFromFields,
	keptFromKey,
	type Reads,
	readRefusal,
	refusedRead,
} from "./authorize";
import type { Opened } from "./drill-open";
import type { DrillScope } from "./drill-seal";
import { type Answered, bind, DEFAULT_QUANTUM, type Execution, execute } from "./execute";
import { allows } from "./grant";
import type { NamesRead } from "./labels";
import { servesRecords } from "./reading";

/** Whether the model lets a query drill: its source, and every measure it reads. */
export const modelDrills = (model: Model, query: WireQuery): boolean =>
	model.sources[query.source]?.drill !== false &&
	query.measures.every((m) => resolveMeasure(model, query.source, m.measure)?.drill !== false);

// Who may read what in a drill (Rules, section 4). A drill reads more than its tile showed: a
// field to break down by, a time field to draw over, the columns of its items. Whatever a
// drill's query reads that its tile did not already show is asked about as a free question
// asks: `view` on each member, and on the source of a field that is not the tile's own source
// (a field through a join, the name a field is shown as). A drill of a free query checks all it
// reads. A drill's own fields (`dd_...`) are checked as the host's member they stand for
// (`drillOwner`), and a field through a join as the joined source's own member, so the host is
// asked only about sources and members it declared, by the id a grant names.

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
 * What one field reads, read on its own as a drill reads a field it adds: all a free question
 * grouped by it alone is asked about (`askedOf`): the field, its source, the name it is shown
 * as, and, where the host asks on every read, what a `ref` reads through its join. A member
 * that is no dimension of its source (a measure) is asked about as itself.
 */
function fieldReads(o: Opened, field: string): Reads {
	const { options } = o.x.rt;
	const source = parseMemberId(field)?.source;
	const known =
		source !== undefined && resolveDimension(options.model, source, field) !== undefined;
	return known ? askedOf(options, fieldRead(field)) : { sources: [], members: [field] };
}

/**
 * The first source or member among `reads` the host does not grant this viewer, if any. The
 * source a drill's tile reads from is not asked about again here: a dashboard's tile reads it
 * under `view` on the dashboard, and a free question's was asked about as the drill opened. So
 * a source is asked about only for a field of another one, as a free question asks.
 */
function refusedOf(o: Opened, reads: Reads) {
	const { principal } = o.scope;
	const { options } = o.x.rt;
	const sources = reads.sources.filter((id) => id !== o.x.query.source);
	const asks = { sources, members: reads.members };
	// A drill opens only for a signed-in viewer (`openDrill`): anyone else is granted nothing.
	if (principal.channel !== "user") return Promise.resolve(asksFor(options, asks)[0]);
	return refusedRead(options, principal.viewer, { ...asks, asked: o.x.asked });
}

/**
 * Whether the viewer may read one field in a drill: one its tile showed, or one the host grants
 * them all it reads (`fieldReads`), each source and member asked once per request. So a field
 * a drill offers, lists as a column or keeps a step on is one its own read then answers.
 */
export async function mayRead(o: Opened, member: string): Promise<boolean> {
	if (disclosed(o).has(member)) return true;
	return (await refusedOf(o, fieldReads(o, member))) === undefined;
}

/** The members of a query's closure, each with the host's member that answers for it, if any. */
function ownedMembers(o: Opened, query: WireQuery) {
	const { model } = o.x.rt.options;
	return queryClosure(model, query).members.map((id) => ({ id, owner: drillOwner(model, id) }));
}

/** All of some reads, as one. */
const together = (reads: readonly Reads[]): Reads => ({
	sources: [...new Set(reads.flatMap((read) => read.sources))],
	members: [...new Set(reads.flatMap((read) => read.members))],
});

/**
 * What a drill's query reads that its tile's own query did not: each member, on its source;
 * and all that the fields the drill uses on purpose read (its steps, the field it breaks down
 * or draws by, the columns it lists), even when the tile filtered on them: a filter is not a
 * field the tile showed.
 */
function addedReads(o: Opened, query: WireQuery, used: readonly string[]): Reads {
	const tile = new Set(ownedMembers(o, o.x.query).flatMap(({ owner }) => owner ?? []));
	const read = ownedMembers(o, query)
		.filter(({ owner }) => owner === undefined || !tile.has(owner))
		.map(({ id }) => id);
	const steps = o.drill.steps.flatMap((s) => stepMembers(s));
	const fields = [...new Set([...steps, ...used])].filter((field) => !disclosed(o).has(field));
	return together([
		{ sources: read.flatMap((id) => parseMemberId(id)?.source ?? []), members: read },
		...fields.map((field) => fieldReads(o, field)),
	]);
}

/** Refused unless the viewer may read everything the drill adds to what the tile showed. */
async function authorize(o: Opened, query: WireQuery, used: readonly string[] = []): Promise<void> {
	const refused = await refusedOf(o, addedReads(o, query, used));
	if (refused !== undefined) throw readRefusal(refused);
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

/**
 * A record field discloses its display name as well as its stored value: the viewer may read
 * all the field reads (`mayRead`), and the name it is shown as is not sensitive, for anyone.
 */
async function mayReadColumn(o: Opened, source: string, member: string) {
	if (!(await mayRead(o, member))) return false;
	const model = o.x.rt.options.model;
	const shown = shownAsMember(model, source, member);
	if (shown === undefined) return true;
	const resolved = resolveDimension(model, source, shown);
	const ref = parseMemberId(shown);
	return (
		resolved !== undefined && ref !== undefined && !isSensitive(model, resolved.source, ref.name)
	);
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
 * members that show it) and the fields of its own order (`recordOrder`), each with what it
 * reads on another source (a `ref`'s label, the name a field is shown as). So what it answers
 * is what reading the rows would: a viewer told the rows open is not then refused them.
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
	const fields = recordOrder(options.model, source).map(([name]) => `${source}.${name}`);
	const kept = await keptFromFields(options, scope.principal, { source, fields }, asked);
	return kept ? "RECORDS_DENIED" : undefined;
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
