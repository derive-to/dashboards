import {
	type Calendar,
	type Cell,
	documentLock,
	isSourceFilters,
	type Model,
	parseMemberId,
	type Result,
	resultColumns,
	type SliceRead,
	type SlicesResponse,
	type WireQuery,
} from "@derive-to/dashboards-core";
import {
	controlMembers,
	localMembers,
	localModel,
	planLocal,
	type Slice,
	sliceInstant,
	sliceQuery,
	type TilePlan,
} from "@derive-to/dashboards-core/local";
import { admitWritten, keptFrom, mayFilterOn } from "./authorize";
import { drillsHere } from "./drill-seal";
import { DEFAULT_QUANTUM, type Execution, execute, maxRowsOf, wire } from "./execute";
import { sliceRules } from "./reading";
import { calendarOf } from "./request";
import { sharedReads } from "./shared-reads";
import { batchOf, type Ctx, concurrencyOf, lineError, streamLines, tileExecution } from "./tiles";

/** A slice that is not every group, or holds values that did not read: no tile is answered from it. */
const INCOMPLETE = {
	code: "SLICE_INCOMPLETE",
	message: "The slice is not every group, or some of its values did not read.",
} as const;

/** A field's labels, for the values the slice holds of it: none of a value it does not hold. */
function labelsHeld(
	labels: Readonly<Record<string, string>>,
	rows: readonly (readonly Cell[])[],
	at: number,
): Record<string, string> {
	// A label is keyed by its value's text: an exact number's digits, anything else as it reads.
	const text = (cell: Cell | undefined) =>
		cell !== null && typeof cell === "object" ? cell.v : String(cell ?? "");
	const held = new Set(rows.map((row) => text(row[at])));
	return Object.fromEntries(Object.entries(labels).filter(([value]) => held.has(value)));
}

/**
 * A slice read as a tile is: composed under the dashboard's lock, planned under the viewer's
 * access (`execute`), one read in the request's batch. A slice cut short, one the viewer can
 * read no row of, or one with values that did not read is not every group as stored: it is
 * refused whole, and the client asks the server for its tiles.
 */
async function readSlice(ctx: Ctx, slice: Slice): Promise<SliceRead> {
	const x: Execution = {
		rt: ctx.rt,
		request: ctx.request,
		principal: ctx.principal,
		now: ctx.now,
		calendar: calendarOf(ctx.rt.options, ctx.doc, ctx.request),
		query: sliceQuery(slice),
		lock: documentLock(ctx.doc),
		coverage: { applied: [], dropped: [] },
		dashboardId: ctx.dashboardId,
		asked: ctx.asked,
		...(ctx.sharedReads === undefined ? {} : { sharedReads: ctx.sharedReads }),
		...(ctx.batch === undefined ? {} : { batch: ctx.batch }),
	};
	try {
		const answer = wire(await execute(x));
		const rows = plainRows(answer.rows);
		if (answer.status !== "complete" || answer.unreadable === true || rows === undefined)
			return { slice, error: INCOMPLETE };
		// A field's place in a row: the day first, then the fields in their order.
		const labels = Object.fromEntries(
			slice.fields.flatMap((member, i) => {
				const named = answer.columns.find((c) => c.member === member)?.labels;
				return named === undefined ? [] : [[member, labelsHeld(named, rows, i + 1)]];
			}),
		);
		return { slice, rows, labels, receipt: answer.receipt };
	} catch (error) {
		return { slice, error: lineError(ctx.rt.options, ctx.request)(error) };
	}
}

/** Whether the viewer may read each of `members`, each asked about as itself (`keptFrom`). */
async function readable(ctx: Ctx, members: readonly string[]): Promise<(m: string) => boolean> {
	const asked = [...new Set(members)];
	const kept = await Promise.all(
		asked.map((m) => keptFrom(ctx.rt.options, ctx.principal, [m], ctx.asked)),
	);
	const refused = new Set(asked.filter((_, i) => kept[i] === true));
	return (m) => !refused.has(m);
}

/** The slices read, as many at once as a request's tiles are (`query.concurrency`), each in its place. */
async function readEach(ctx: Ctx, planned: readonly Slice[]): Promise<SliceRead[]> {
	const said = lineError(ctx.rt.options, ctx.request, ctx.batch);
	const jobs = planned.map((slice) => () => readSlice(ctx, slice));
	const read: SliceRead[] = [];
	for await (const line of streamLines(jobs, concurrencyOf(ctx.rt), said, ctx.batch)) {
		if ("done" in line) break;
		const slice = planned[line.i];
		if (slice !== undefined) read[line.i] = line.ok ? line.result : { slice, error: line.error };
	}
	return read;
}

/**
 * The slices a client is sent, within a budget of rows for the whole tab: in the order the tab's
 * tiles were asked (the first on screen first), each slice while the rows sent so far and its own
 * fit; a slice past it is refused whole, and its tiles are the server's. Each slice is within the
 * row cap already; this bounds what one tab holds in the browser (`4 * maxRows`, 20,000 rows by
 * default).
 */
export function withinBudget<
	R extends { slice: Slice } & ({ rows: readonly unknown[] } | { error: unknown }),
>(read: readonly R[], budget: number): (R | { slice: Slice; error: typeof OVER_BUDGET })[] {
	let sent = 0;
	return read.map((s) => {
		if ("error" in s) return s;
		if (sent + s.rows.length > budget) return { slice: s.slice, error: OVER_BUDGET };
		sent += s.rows.length;
		return s;
	});
}

/** A slice past the tab's budget of rows: its tiles are the server's. */
const OVER_BUDGET = {
	code: "SLICE_INCOMPLETE",
	message:
		"The tab's slices hold more rows than one tab is sent; this one's tiles are the server's.",
} as const;

/** Whether a client's model holds every member a tile's query names: one it lacks is the server's. */
function holdsTile(model: Model, query: WireQuery): boolean {
	const source = model.sources[query.source];
	const name = (id: string) => parseMemberId(id)?.name ?? "";
	const dimensions = (query.dimensions ?? []).every(
		(d) => source?.dimensions[name(d.member)] !== undefined,
	);
	return dimensions && query.measures.every((m) => source?.measures[name(m.measure)] !== undefined);
}

/**
 * Every filter the viewer wrote in their picks (a `filters` pick), asked about as a free
 * question before anything is read: a slice holds the fields such a filter narrows by, so one
 * the viewer may not read is refused here, not grouped into rows they receive.
 */
async function admitPicks(ctx: Ctx): Promise<void> {
	const written = Object.values(ctx.picks).flatMap((pick) =>
		isSourceFilters(pick) ? Object.entries(pick.bySource) : [],
	);
	// oxlint-disable-next-line no-await-in-loop -- one filter at a time, each member asked once per request
	await Promise.all(
		written.map(([source, filter]) =>
			admitWritten(ctx.rt.options, ctx.principal, { source, filter, asked: ctx.asked }),
		),
	);
}

/**
 * The fields of the slices read the viewer may filter on themselves (`mayFilterOn`): a later
 * filter pick that names only these is answered in the browser, any other by the server.
 */
async function filterableOf(ctx: Ctx, read: readonly Slice[]): Promise<string[]> {
	const fields = [
		...new Set(read.flatMap((s) => s.fields.map((member) => `${s.source}\u0000${member}`))),
	];
	const allowed = await Promise.all(
		fields.map((key) => {
			const [source = "", member = ""] = key.split("\u0000");
			return mayFilterOn(ctx.rt.options, ctx.principal, { source, member, asked: ctx.asked });
		}),
	);
	return [
		...new Set(
			fields.filter((_, i) => allowed[i] === true).map((key) => key.split("\u0000")[1] ?? ""),
		),
	];
}

/**
 * A tab's slices under the viewer's picks, and what a client needs to answer its tiles from
 * them: the tiles each answers with their columns, and the members it reads (`localModel`). All
 * of it at one instant, floored as every read's is, which the client answers at too. Unless the
 * host sets `query.slices: true` it serves none, and every tile is the server's.
 */
export async function readSlices(at: Ctx, widgets: readonly string[]): Promise<SlicesResponse> {
	const { options } = at.rt;
	const ctx = slicesCtx(at);
	const calendar = calendarOf(options, ctx.doc, ctx.request);
	const base = { calendar, now: ctx.now.toISOString(), maxRows: maxRowsOf(options) };
	if (options.query?.slices !== true) return { ...base, ...noSlices(widgets) };
	await admitPicks(ctx);
	const plan = await planOf(ctx, widgets, calendar);
	const slices = withinBudget(await readEach(ctx, plan.slices), 4 * base.maxRows);
	// A slice refused or cut short answers no tile, and its members go to no client.
	const read = slices.flatMap((s) => ("error" in s ? [] : [s.slice]));
	const model = await clientModel(ctx, read, plan.measures);
	// Required filters are applied to each slice as it is read (`bind`), as to each tile: only
	// the policy's data goes to a client, which composes with it.
	const { required: _required, ...policy } = options.compose ?? {};
	return {
		...base,
		slices,
		tiles: plan.tiles.map((t) => tileOf(ctx, t, { slices, model })),
		model,
		filterable: await filterableOf(ctx, read),
		...(options.compose === undefined ? {} : { policy }),
	};
}

/** A request's context for its slices: one floored instant, one read batch, shared reads where the host shares them. */
function slicesCtx(at: Ctx): Ctx {
	const { options } = at.rt;
	const quantum = options.cache?.quantum ?? DEFAULT_QUANTUM;
	const shared = (options.query?.shareReads?.length ?? 0) > 0 ? { sharedReads: sharedReads() } : {};
	return {
		...at,
		...shared,
		now: new Date(sliceInstant(at.now, quantum)),
		batch: batchOf(at.rt, at.request),
	};
}

/** The tab planned into slices, under the host's rules for each source (asked once each). */
async function planOf(ctx: Ctx, widgets: readonly string[], calendar: Calendar) {
	const { options } = ctx.rt;
	const rules = new Map<string, ReturnType<typeof sliceRules>>();
	const rulesOf = (source: string) => {
		const known = rules.get(source) ?? sliceRules({ options, request: ctx.request, source });
		rules.set(source, known);
		return known;
	};
	return planLocal({
		model: options.model,
		doc: ctx.doc,
		widgets,
		picks: ctx.picks,
		now: ctx.now,
		calendar,
		other: (source) => rulesOf(source).other,
		groups: (source) => rulesOf(source).groups,
		reads: await readable(ctx, controlMembers(ctx.doc)),
		...(options.compose === undefined ? {} : { policy: options.compose }),
	});
}

/** One planned tile as a client reads it: its slice and columns, whether it drills; or why the server answers it. */
function tileOf(
	ctx: Ctx,
	t: TilePlan,
	read: { slices: readonly SliceRead[]; model: Model },
): SlicesResponse["tiles"][number] {
	if (!("slice" in t)) return t;
	const { query } = tileExecution(ctx, { widgetId: t.widgetId });
	const slice = read.slices[t.slice];
	if (slice === undefined || "error" in slice || !holdsTile(read.model, query))
		return { widgetId: t.widgetId, unfit: "refused" };
	const drills = drillsHere({ rt: ctx.rt, principal: ctx.principal }, query);
	return {
		...t,
		columns: resultColumns(ctx.rt.options.model, query),
		...(drills ? {} : { drills: false as const }),
	};
}

/** The client's model of the slices read: only the members the viewer may read (`keptFrom`). */
async function clientModel(ctx: Ctx, read: readonly Slice[], measures: readonly string[]) {
	const { options } = ctx.rt;
	const at = { doc: ctx.doc, slices: read, picks: ctx.picks, measures };
	const keep = await readable(ctx, localMembers(options.model, at));
	return localModel(options.model, { ...at, keep });
}

/** No slice, and every tile the server's: the host serves none (`query.slices` is not true). */
function noSlices(widgets: readonly string[]) {
	return {
		slices: [],
		tiles: widgets.map((widgetId) => ({ widgetId, unfit: "off" as const })),
		model: { version: 1 as const, sources: {} },
		filterable: [],
	};
}

/** An answer's rows as plain cells: a slice reads no total or Other, so a mark is no slice. */
function plainRows(rows: Result["rows"]): readonly (readonly Cell[])[] | undefined {
	const plain: Cell[][] = [];
	for (const row of rows) {
		const cells: Cell[] = [];
		for (const cell of row) {
			if (typeof cell === "object" && cell !== null && "mark" in cell) return undefined;
			cells.push(cell);
		}
		plain.push(cells);
	}
	return plain;
}
