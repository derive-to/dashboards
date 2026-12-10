import {
	type Calendar,
	type Cell,
	documentLock,
	type Result,
	resultColumns,
	type SliceRead,
	type SlicesResponse,
} from "@derive-to/dashboards-core";
import {
	localMembers,
	localModel,
	planLocal,
	type Slice,
	sliceQuery,
} from "@derive-to/dashboards-core/local";
import { keptFrom } from "./authorize";
import { type Execution, execute, wire } from "./execute";
import { sliceRules } from "./reading";
import { calendarOf } from "./request";
import { type Ctx, lineError, tileExecution } from "./tiles";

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

/**
 * A tab's slices under the viewer's picks, and what a client needs to answer its tiles from
 * them: the tiles each answers with their columns, and the members it reads (`localModel`).
 */
export async function readSlices(ctx: Ctx, widgets: readonly string[]): Promise<SlicesResponse> {
	const { options } = ctx.rt;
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
		...(options.compose === undefined ? {} : { policy: options.compose }),
	});
	const slices = await Promise.all(plan.slices.map((slice) => readSlice(ctx, slice)));
	// A slice refused or cut short answers no tile, and its members go to no client.
	const read = slices.flatMap((s) => ("error" in s ? [] : [s.slice]));
	const tiles = plan.tiles.map((t) => {
		const refused = "slice" in t && "error" in (slices[t.slice] ?? { error: true });
		if (!("slice" in t) || refused)
			return { widgetId: t.widgetId, unfit: "unfit" in t ? t.unfit : "refused" };
		const { query } = tileExecution(ctx, { widgetId: t.widgetId });
		return { ...t, columns: resultColumns(options.model, query) };
	});
	const model = await clientModel(ctx, read);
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
async function clientModel(ctx: Ctx, read: readonly Slice[]) {
	const { options } = ctx.rt;
	const at = { doc: ctx.doc, slices: read, picks: ctx.picks };
	const members = localMembers(options.model, at);
	const kept = await Promise.all(
		members.map((m) => keptFrom(options, ctx.principal, [m], ctx.asked)),
	);
	const refused = new Set(members.filter((_, i) => kept[i] === true));
	return localModel(options.model, { ...at, keep: (m) => !refused.has(m) });
}

/** No slice and every tile on the server: the host composes tiles with code of its own. */
async function composedByHost(
	ctx: Ctx,
	widgets: readonly string[],
	calendar: Calendar,
): Promise<SlicesResponse> {
	const tiles = widgets.map((widgetId) => ({ widgetId, unfit: "policy" }));
	const model = await clientModel(ctx, []);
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
