import {
	type Cell,
	type DrillSummary,
	resultColumns,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { drillMeasure, type LineSemantics, parentQuery } from "@derive-to/dashboards-core/internal";
import { drillRead } from "./drill-access";
import type { Opened } from "./drill-open";
import { composedOn, lineValue } from "./drill-summary";
import { numberOf } from "./drill-totals";

/**
 * The step before's value, read now beside the drill's own (Rules, section 2): only for a line
 * that adds up, below the root. Read live, as the drill's own value is, so a share never divides
 * a count of now by a count of when the chart was drawn.
 */

/** The share of the step before: none for a part below zero or a parent that is not above it. */
export function shareFrom(
	value: Cell,
	parent: Awaited<ReturnType<typeof parentOf>>,
): DrillSummary["share"] {
	const part = numberOf(value);
	if (part === undefined || part < 0 || parent === undefined || parent.value <= 0) return undefined;
	return {
		value: part / parent.value,
		of: parent.of,
		...(parent.of === "tile" ? { total: parent.total } : {}),
	};
}

/** Whether the drill is a step below the root: the root has no step before it. */
const belowRoot = (o: Opened) => (o.selections.at(-1)?.steps.length ?? 0) > 0;

/**
 * The step before's value, read now beside the drill's own, for a line that adds up below the
 * root: with a sum's least row value, none when a row may be negative.
 */
export async function parentOf(o: Opened, set: WireQuery, line: LineSemantics) {
	if (!line.additive || !belowRoot(o)) return;
	const before = o.selections.slice(0, -1).flatMap((s) => s.steps);
	const { query, least } = parentQuery(o.x.rt.options.model, composedOn(o, before), o.drill);
	const answer = await drillRead(o, query);
	const entry = drillMeasure(set, o.drill) ?? "m1";
	if (least !== undefined && (numberOf(lineValue(answer, least)) ?? -1) < 0) return;
	const total = lineValue(answer, entry);
	const value = numberOf(total);
	const of: "parent" | "tile" = before.length === 0 ? "tile" : "parent";
	return value === undefined ? undefined : { value, total, of };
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
