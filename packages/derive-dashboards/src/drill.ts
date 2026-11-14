import {
	composeDrill,
	countQuery,
	type Drill,
	type DrillAnswer,
	type DrillItems,
	type DrillView,
	isMark,
	itemsOff,
	itemsShape,
	lineQuery,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";
import { authorizeFree } from "./authorize";
import { checkSteps, clockOf, readableFor, running } from "./drill-context";
import { breakdownOrTrend, numberOf } from "./drill-views";
import { type Execution, execute, executeItems } from "./execute";

// A drill is more `where` on the tile's own query, composed by core's written rules: the steps'
// values become filters ANDed onto the composed query (picks, range, lock, required filters,
// tenancy and row rules all still apply), so a drill can only narrow what the tile reads.

const ITEMS_LIMIT = 50;

/** The rows behind a drill as one query with no grouping, composed onto the tile's. */
export function drilledSet(x: Execution, drill: Drill): WireQuery {
	return composeDrill({
		model: x.rt.options.model,
		query: x.query,
		drill,
		readable: readableFor(x),
		clock: clockOf(x),
	});
}

/** A free query's items: the viewer needs `view` on each column they show, as `/query/records` asks. */
async function checkColumns(
	x: Execution,
	source: string,
	columns: readonly string[],
): Promise<void> {
	if (x.dashboardId !== undefined || x.principal.channel !== "user") return;
	const dimensions = columns.map((n, i) => ({
		id: `d${i + 1}` as const,
		member: `${source}.${n}`,
	}));
	await authorizeFree(x.rt.options, x.principal.viewer, { ...x.query, dimensions });
}

/** A page of a drill's items, each with its key and values, and how many rows there are in all. */
async function items(
	x: Execution,
	set: WireQuery,
	drill: Drill,
	view: Extract<DrillView, { by: "items" }>,
): Promise<DrillItems> {
	const { model } = x.rt.options;
	const off = itemsOff(model, set, drill);
	if (off !== undefined)
		throw new EngineError(
			"ITEMS_OFF",
			off === "formula"
				? "This value is computed by a formula, not counted from rows, so it lists no items."
				: "This value counts distinct entities, not rows, so it lists no items.",
		);
	const rows = lineQuery(model, set, drill);
	const shape = itemsShape(model, set, drill);
	await checkColumns(x, set.source, shape.columns);
	const counting = countQuery(model, rows);
	const after = view.after === undefined ? {} : { after: view.after };
	const [page, counted] = await Promise.all([
		executeItems(running(x, rows), { limit: view.limit ?? ITEMS_LIMIT, shape, ...after }),
		counting === undefined ? undefined : execute(running(x, counting)),
	]);
	const first = counted?.rows[0]?.[0];
	const count = first === undefined || isMark(first) ? undefined : numberOf(first);
	return { by: "items", ...page, ...(count === undefined ? {} : { count }) };
}

/**
 * The rows behind a mark of a composed tile or query: broken down by a field, over time, or as
 * a page of its items. Each step is checked against the tile, and a step on a field the tile
 * does not group by needs `view` on that field.
 */
export async function runDrill(x: Execution, drill: Drill, view: DrillView): Promise<DrillAnswer> {
	const set = drilledSet(x, drill);
	await checkSteps(x, drill);
	if (view.by === "items") return items(x, set, drill, view);
	return breakdownOrTrend(x, { set, drill, view });
}
