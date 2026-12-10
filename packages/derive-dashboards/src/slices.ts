import {
	type Calendar,
	type Cell,
	documentLock,
	type Model,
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
} from "@derive-to/dashboards-core/local";
import { keptFrom } from "./authorize";
import { DEFAULT_QUANTUM, type Execution, execute, wire } from "./execute";
import { sliceRules } from "./reading";
import { calendarOf } from "./request";
import { type Ctx, concurrencyOf, lineError, streamLines, tileExecution } from "./tiles";

/**
 * A slice read as a tile is: composed under the dashboard's lock, planned under the viewer's
 * access (`execute`), one read. A slice cut short, or one the viewer can read no row of, is not
 * every group: it is refused whole, and the client asks the server for its tiles.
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
	};
	try {
		const answer = wire(await execute(x));
		const rows = plainRows(answer.rows);
		if (answer.status === "truncated" || answer.unreadable === true || rows === undefined)
			return {
				slice,
				error: { code: "SLICE_INCOMPLETE", message: "The slice is not every group." },
			};
		const labels = Object.fromEntries(
			answer.columns.flatMap((c) =>
				c.role === "dimension" && c.member !== undefined && c.labels !== undefined
					? [[c.member, c.labels]]
					: [],
			),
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
	const said = lineError(ctx.rt.options, ctx.request);
	const jobs = planned.map((slice) => () => readSlice(ctx, slice));
	const read: SliceRead[] = [];
	for await (const line of streamLines(jobs, concurrencyOf(ctx.rt), said)) {
		if ("done" in line) break;
		const slice = planned[line.i];
		if (slice !== undefined) read[line.i] = line.ok ? line.result : { slice, error: line.error };
	}
	return read;
}

/** Whether a client's model holds every member a tile's query names: one it lacks is the server's. */
function holdsTile(model: Model, query: WireQuery): boolean {
	const source = model.sources[query.source];
	const name = (id: string) => id.slice(id.indexOf(".") + 1);
	const dimensions = (query.dimensions ?? []).every(
		(d) => source?.dimensions[name(d.member)] !== undefined,
	);
	return dimensions && query.measures.every((m) => source?.measures[name(m.measure)] !== undefined);
}

/**
 * A tab's slices under the viewer's picks, and what a client needs to answer its tiles from
 * them: the tiles each answers with their columns, and the members it reads (`localModel`). All
 * of it at one instant, floored as every read's is, which the client answers at too.
 */
export async function readSlices(at: Ctx, widgets: readonly string[]): Promise<SlicesResponse> {
	const { options } = at.rt;
	const quantum = options.cache?.quantum ?? DEFAULT_QUANTUM;
	const ctx: Ctx = { ...at, now: new Date(sliceInstant(at.now, quantum)) };
	const calendar = calendarOf(options, ctx.doc, ctx.request);
	const rules = (source: string) => sliceRules({ options, request: ctx.request, source });
	// Required filters are the host's code, which a client cannot run: no tile is answered there.
	const { required, ...shared } = options.compose ?? {};
	if (required !== undefined) return composedByHost(ctx, widgets, calendar);
	const policy = options.compose === undefined ? {} : { policy: shared };
	const plan = planLocal({
		model: options.model,
		doc: ctx.doc,
		widgets,
		picks: ctx.picks,
		now: ctx.now,
		calendar,
		other: (source) => rules(source).other,
		groups: (source) => rules(source).groups,
		reads: await readable(ctx, controlMembers(ctx.doc)),
		...(options.compose === undefined ? {} : { policy: options.compose }),
	});
	const slices = await readEach(ctx, plan.slices);
	// A slice refused or cut short answers no tile, and its members go to no client.
	const read = slices.flatMap((s) => ("error" in s ? [] : [s.slice]));
	const model = await clientModel(ctx, read, plan.measures);
	const tiles = plan.tiles.map((t) => {
		if (!("slice" in t)) return t;
		const { query } = tileExecution(ctx, { widgetId: t.widgetId });
		const refused = "error" in (slices[t.slice] ?? { error: true }) || !holdsTile(model, query);
		if (refused) return { widgetId: t.widgetId, unfit: "refused" };
		return { ...t, columns: resultColumns(options.model, query) };
	});
	const maxRows = options.query?.maxRows;
	return {
		slices,
		tiles,
		model,
		calendar,
		now: ctx.now.toISOString(),
		...policy,
		...(maxRows === undefined ? {} : { maxRows }),
	};
}

/** The client's model of the slices read: only the members the viewer may read (`keptFrom`). */
async function clientModel(ctx: Ctx, read: readonly Slice[], measures: readonly string[]) {
	const { options } = ctx.rt;
	const at = { doc: ctx.doc, slices: read, picks: ctx.picks, measures };
	const keep = await readable(ctx, localMembers(options.model, at));
	return localModel(options.model, { ...at, keep });
}

/** No slice and every tile on the server: the host composes tiles with code of its own. */
async function composedByHost(
	ctx: Ctx,
	widgets: readonly string[],
	calendar: Calendar,
): Promise<SlicesResponse> {
	const tiles = widgets.map((widgetId) => ({ widgetId, unfit: "policy" }));
	const model = await clientModel(ctx, [], []);
	return { slices: [], tiles, model, calendar, now: ctx.now.toISOString() };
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
