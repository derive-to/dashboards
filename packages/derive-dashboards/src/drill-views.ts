import {
	breakdownQuery,
	type Cell,
	composeDrill,
	type Drill,
	type DrillGrouped,
	type DrillView,
	drillMeasure,
	isMark,
	itemsOff,
	lineQuery,
	type ResultCell,
	trendQuery,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";
import { additive, clockOf, offeredFields, readableFor, running } from "./drill-context";
import { type Answered, type Execution, execute } from "./execute";

type Ask = { set: WireQuery; drill: Drill; view: Exclude<DrillView, { by: "items" }> };

/** A value cell as a plain cell: a mark (Other, Total) has no value of its own here. */
const plainCell = (cell: ResultCell | undefined): Cell =>
	cell === undefined || isMark(cell) ? null : cell;

/** A number from a count or sum's cell, exact ones from their digits. */
export const numberOf = (cell: Cell): number | undefined => {
	const v = typeof cell === "object" && cell !== null ? Number(cell.v) : cell;
	return typeof v === "number" && Number.isFinite(v) ? v : undefined;
};

/** The drill's own value of its line: the one row of its set, at that line's column. */
function lineValue(answer: Answered, line: string | undefined): Cell {
	const at = answer.columns.findIndex((c) => c.id === (line ?? "m1"));
	return plainCell(answer.rows[0]?.[Math.max(0, at)]);
}

/** The query a grouped view runs: Breakdown by its field (the first offered by default), or Over time. */
function viewQuery(x: Execution, ask: Ask, offered: readonly string[]) {
	const { drill, view } = ask;
	// The rows the line counts, so a breakdown or a trend adds up to the line's own value.
	const set = lineQuery(x.rt.options.model, ask.set, drill);
	if (view.by === "trend") {
		const query = trendQuery(x.rt.options.model, set, clockOf(x), view.grain);
		return { query, grain: query.time?.grain };
	}
	const member = view.member ?? offered[0];
	if (member === undefined) return { query: set };
	if (!offered.includes(member))
		throw new EngineError(
			"DRILL_INVALID",
			`"${member}" is not a field this drill can be broken down by.`,
		);
	return { query: breakdownQuery(set, member, drill), member };
}

/** The share of the step before, when the line adds up and there is a step before. */
async function shareOf(x: Execution, ask: Ask, count: Cell): Promise<number | undefined> {
	const { drill } = ask;
	if (drill.steps.length === 0 || !additive(x, ask.set, drill)) return undefined;
	const parent = composeDrill({
		model: x.rt.options.model,
		query: x.query,
		drill: { ...drill, steps: drill.steps.slice(0, -1) },
		readable: readableFor(x),
		clock: clockOf(x),
	});
	const whole = numberOf(
		lineValue(await execute(running(x, parent)), drillMeasure(ask.set, drill)),
	);
	const part = numberOf(count);
	return whole === undefined || part === undefined || whole === 0 ? undefined : part / whole;
}

/**
 * A drill's Breakdown or Over time: an answer of its own, the drill's own value of its line
 * (the mark's value, for every kind of measure, since its rows are exactly the mark's), its
 * share of the step before, and the fields it can be broken down by.
 */
export async function breakdownOrTrend(x: Execution, ask: Ask): Promise<DrillGrouped> {
	const fields = await offeredFields(x, ask.drill);
	const { query, member, grain } = viewQuery(
		x,
		ask,
		fields.map((f) => f.id),
	);
	const [answer, own] = await Promise.all([
		execute(running(x, query)),
		execute(running(x, ask.set)),
	]);
	const count = lineValue(own, drillMeasure(ask.set, ask.drill));
	const share = await shareOf(x, ask, count);
	const off = itemsOff(x.rt.options.model, ask.set, ask.drill);
	return {
		...answer,
		by: ask.view.by,
		count,
		offered: fields,
		...(share === undefined ? {} : { share }),
		...(member === undefined ? {} : { member }),
		...(grain === undefined ? {} : { grain }),
		...(off === undefined ? {} : { itemsOff: off }),
	};
}
