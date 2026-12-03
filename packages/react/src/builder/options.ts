import { parseMemberId } from "@derive-to/dashboards-core";
import type { Meta } from "./labels";
import type { PickerOption } from "./Picker";

type Measure = Meta["sources"][number]["measures"][number];

/**
 * How a measure aggregates, and its unit: "sum · USD". A label that already says how ("Cycle
 * time, 90th percentile") is not told again.
 */
export const measureHint = (m: Pick<Measure, "aggregate" | "unit"> & { label?: string }) => {
	if (m.aggregate === undefined) return;
	const said = m.label?.toLowerCase().includes(m.aggregate.toLowerCase()) === true;
	const hint = [said ? "" : m.aggregate, m.unit].filter(Boolean).join(" · ");
	return hint === "" ? undefined : hint;
};

/**
 * Every measure the viewer may use, grouped by source, with how it aggregates. Once a widget
 * has a source, its measures come first; another source's are marked as starting over, since
 * one widget reads one source. With none yet, the source with the most measures leads.
 */
export function measureOptions(meta: Meta, current?: string, startsNew = ""): PickerOption[] {
	const sources = meta.sources.toSorted((a, b) => {
		if (current !== undefined) return Number(b.name === current) - Number(a.name === current);
		return b.measures.length - a.measures.length;
	});
	return sources.flatMap((s) =>
		s.measures.filter(asksNothing).map((m) => {
			const hint = measureHint(m);
			const away = current !== undefined && s.name !== current;
			return {
				id: m.id,
				label: m.label,
				group: away ? `${s.label} · ${startsNew}` : s.label,
				...(hint === undefined ? {} : { hint }),
			};
		}),
	);
}

/**
 * Whether a member is one a picker can offer as it is: it takes no parameter. One that does (the
 * key of a field kept per tenant) needs a value the builder does not ask for yet.
 */
const asksNothing = (m: { params?: object }) => m.params === undefined;

/** What a field is picked for: to split by, to filter by, or as the dates in Over time. */
export type FieldUse = "group" | "filter" | "time";

/**
 * The fields a query on `source` can use: its own, then each one-row join's
 * (`task.assignee.name`). Time fields are for Over time alone. A field the model keeps out of
 * Breakdown (`drill: false`) is no field to group by; it still filters.
 */
export function fieldOptions(meta: Meta, source: string, use: FieldUse = "filter"): PickerOption[] {
	const own = meta.sources.find((s) => s.name === source);
	if (own === undefined) return [];
	const time = use === "time";
	const fits = (d: Measure) =>
		(d.type === "time") === time && asksNothing(d) && (use !== "group" || d.drill !== false);
	const mine = own.dimensions
		.filter(fits)
		.map((d) => ({ id: d.id, label: d.label, group: own.label, hint: d.type }));
	const joined = time
		? []
		: own.joins.flatMap((join) => {
				const target = meta.sources.find((s) => s.name === join.source);
				return (target?.dimensions ?? []).flatMap((d) => {
					const ref = parseMemberId(d.id);
					if (!fits(d) || ref === undefined || ref.join !== undefined) return [];
					const id = `${source}.${join.name}.${ref.name}`;
					return [{ id, label: `${join.label} › ${d.label}`, group: join.label, hint: d.type }];
				});
			});
	return [...mine, ...joined];
}
