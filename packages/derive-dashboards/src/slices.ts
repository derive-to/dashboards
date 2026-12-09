import {
	documentLock,
	resultColumns,
	type SliceRead,
	type SlicesResponse,
} from "@derive-to/dashboards-core";
import { localModel, planLocal, type Slice, sliceQuery } from "@derive-to/dashboards-core/local";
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
		if (answer.status === "truncated" || answer.unreadable === true)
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
		return { slice, rows: answer.rows, labels, receipt: answer.receipt };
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
	const plan = planLocal({
		model: options.model,
		doc: ctx.doc,
		widgets,
		picks: ctx.picks,
		now: ctx.now,
		calendar,
		other: (source) => rules(source).other,
		groups: (source) => rules(source).groups,
	});
	const slices = await Promise.all(plan.slices.map((slice) => readSlice(ctx, slice)));
	const tiles = plan.tiles.map((t) => {
		if (!("slice" in t)) return { widgetId: t.widgetId, unfit: t.unfit };
		const { query } = tileExecution(ctx, { widgetId: t.widgetId });
		return { ...t, columns: resultColumns(options.model, query) };
	});
	return {
		slices,
		tiles,
		model: localModel(options.model, { doc: ctx.doc, slices: plan.slices }),
		calendar,
	};
}
