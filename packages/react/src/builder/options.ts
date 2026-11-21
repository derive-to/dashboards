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
		s.measures.map((m) => {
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
 * The fields a query on `source` can group or filter by: its own, then each one-row join's
 * (`task.assignee.name`). Time fields only when asked for; they go in Over time.
 */
export function fieldOptions(meta: Meta, source: string, time = false): PickerOption[] {
	const own = meta.sources.find((s) => s.name === source);
	if (own === undefined) return [];
	const fits = (type: string) => (type === "time") === time;
	const mine = own.dimensions
		.filter((d) => fits(d.type))
		.map((d) => ({ id: d.id, label: d.label, group: own.label, hint: d.type }));
	const joined = time
		? []
		: own.joins.flatMap((join) => {
				const target = meta.sources.find((s) => s.name === join.source);
				return (target?.dimensions ?? []).flatMap((d) => {
					const ref = parseMemberId(d.id);
					if (!fits(d.type) || ref === undefined || ref.join !== undefined) return [];
					const id = `${source}.${join.name}.${ref.name}`;
					return [{ id, label: `${join.label} › ${d.label}`, group: join.label, hint: d.type }];
				});
			});
	return [...mine, ...joined];
}
