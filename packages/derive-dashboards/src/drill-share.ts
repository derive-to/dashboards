import {
	type Cell,
	type DrillSummary,
	resultColumns,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { drillMeasure, type LineSemantics, parentQuery } from "@derive-to/dashboards-core/engine";
import { drillRead } from "./drill-access";
import type { Opened } from "./drill-open";
import { composedOn, lineValue } from "./drill-summary";
import { numberOf } from "./drill-totals";

/** The value of the step before, and whether its rows may be negative, when no read is needed. */
function knownParent(
	o: Opened,
	entry: string,
): { value: number; of: "parent" | "tile" } | undefined {
	if (o.foreign) return undefined;
	const depth = o.selections.length;
	if (depth === 1) {
		const total = o.pinned.totals?.[entry];
		return total === undefined ? undefined : { value: total, of: "tile" };
	}
	const before = numberOf(o.selections[depth - 2]?.clicked?.[entry]);
	return before === undefined ? undefined : { value: before, of: "parent" };
}

/**
 * The share of the step before (Rules, section 2): only for a line that adds up, never at the
 * root or a total, and only when no row can be negative. A count's rows cannot be, and its
 * parent is read from what was drawn; a sum's parent is read with its least row value, so a
 * parent of 50 made of 100 and -50 gives no 200% child.
 */
export async function shareOf(
	o: Opened,
	set: WireQuery,
	line: LineSemantics,
	value: Cell,
): Promise<DrillSummary["share"]> {
	const part = numberOf(value);
	if (part === undefined || !mayShare(o, line, part)) return undefined;
	const entry = drillMeasure(set, o.drill) ?? "m1";
	const known = line.counted ? knownParent(o, entry) : undefined;
	const parent = known ?? (await readParent(o, set));
	if (parent === undefined || parent.value <= 0) return undefined;
	return { value: part / parent.value, of: parent.of };
}

/** A share is shown only for a line that adds up, a part that is not negative, below the root. */
const mayShare = (o: Opened, line: LineSemantics, part: number) =>
	line.additive && part >= 0 && (o.selections.at(-1)?.steps.length ?? 0) > 0;

/** The step before's value, read with a sum's least row value; none when a row may be negative. */
async function readParent(o: Opened, set: WireQuery) {
	const before = o.selections.slice(0, -1).flatMap((s) => s.steps);
	const { query, least } = parentQuery(o.x.rt.options.model, composedOn(o, before), o.drill);
	const answer = await drillRead(o, query);
	const entry = drillMeasure(set, o.drill) ?? "m1";
	if (least !== undefined && (numberOf(lineValue(answer, least)) ?? -1) < 0) return;
	const value = numberOf(lineValue(answer, entry));
	const of: "parent" | "tile" = before.length === 0 ? "tile" : "parent";
	return value === undefined ? undefined : { value, of };
}

/** The label of the field a line counts only where set ("Hours"). */
export function operandLabel(o: Opened, line: LineSemantics): string | undefined {
	if (line.value === undefined || line.semantics !== "non-null") return undefined;
	const [column] = resultColumns(o.x.rt.options.model, {
		...o.x.query,
		dimensions: [{ id: "d1", member: line.value }],
	});
	return column?.label;
}
