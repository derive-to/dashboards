import {
	breakdownQuery,
	type Drill,
	type DrillExplanationView,
	type DrillField,
	type DrillGroupedView,
	type DrillSummary,
	type DrillView,
	formulaRefs,
	population,
	trendQuery,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";
import { clockOf, running } from "./drill-context";
import type { Opened } from "./drill-open";
import { sealSelections } from "./drill-seal";
import { lineValue, numberOf } from "./drill-summary";
import { execute } from "./execute";

/** A group of this many rows or fewer opens on its items. */
const SMALL_GROUP = 20;

const unsupported = (reason: string): never => {
	throw new EngineError("DRILL_UNSUPPORTED", reason);
};

/** The view a drill opens on when it names none (Breakdown with no field): Rules, section 5. */
function firstView(summary: DrillSummary, offered: readonly DrillField[]): DrillView {
	const count = summary.itemCount === undefined ? undefined : numberOf(summary.itemCount);
	if (summary.can.items.ok && count !== undefined && count <= SMALL_GROUP) return { by: "items" };
	const [first] = offered;
	if (first !== undefined) return { by: "breakdown", member: first.id };
	if (summary.can.trend.ok) return { by: "trend" };
	return summary.can.explanation.ok ? { by: "explanation" } : { by: "items" };
}

/**
 * The view a drill shows, normalized: Breakdown with no field picks the first view by the rules;
 * a view the drill cannot show is refused with its reason.
 */
export function chosenView(
	view: DrillView,
	summary: DrillSummary,
	offered: readonly DrillField[],
): DrillView {
	const chosen =
		view.by === "breakdown" && view.member === undefined ? firstView(summary, offered) : view;
	const can = summary.can[chosen.by];
	if (!can.ok) unsupported(can.reason);
	if (chosen.by === "breakdown" && !offered.some((f) => f.id === chosen.member))
		unsupported(`"${chosen.member ?? ""}" is not a field this drill can be broken down by.`);
	return chosen;
}

/** A Breakdown or Over time of the line's population, a sealed selection per row. */
export async function groupedView(
	o: Opened,
	set: WireQuery,
	view: Extract<DrillView, { by: "breakdown" | "trend" }>,
	offered: DrillField[],
): Promise<DrillGroupedView> {
	const { model } = o.x.rt.options;
	const rows = population(model, set, o.drill);
	const query =
		view.by === "trend"
			? trendQuery(model, rows, clockOf(o.x), view.grain)
			: breakdownQuery(rows, view.member ?? "", o.drill);
	const answer = await execute(running(o.x, query));
	const grain = query.time?.grain;
	return {
		by: view.by,
		answer,
		selections: await sealSelections(o.scope, answer),
		offered,
		...(view.by === "breakdown" && view.member !== undefined ? { member: view.member } : {}),
		...(view.by === "trend" && grain !== undefined ? { grain } : {}),
	};
}

/** A formula's parts: each measure it reads, with its own value; each drills as its own line. */
export async function explanationView(
	o: Opened,
	set: WireQuery,
	drill: Drill,
): Promise<DrillExplanationView> {
	const calc = set.calc?.find((c) => c.id === drill.measure);
	const refs = [
		...new Set((calc === undefined ? [] : formulaRefs(calc.formula)).map((r) => r.ref)),
	];
	const own = await execute(running(o.x, set));
	const operands = refs.map((entry) => ({
		entry,
		label: own.columns.find((c) => c.id === entry)?.label ?? entry,
		value: lineValue(own, entry),
	}));
	return { by: "explanation", operands };
}
