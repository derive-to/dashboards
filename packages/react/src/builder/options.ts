import type { Meta } from "./labels";
import type { PickerOption } from "./Picker";

/** Every measure the viewer may use, grouped by source, with how it aggregates. */
export function measureOptions(meta: Meta): PickerOption[] {
	return meta.sources.flatMap((s) =>
		s.measures.map((m) => ({
			id: m.id,
			label: m.label,
			group: s.label,
			...(m.aggregate === undefined
				? {}
				: { hint: m.unit === undefined ? m.aggregate : `${m.aggregate} · ${m.unit}` }),
		})),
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
				return (target?.dimensions ?? [])
					.filter((d) => fits(d.type))
					.map((d) => ({
						id: `${source}.${join.name}.${d.id.split(".").at(-1) ?? d.id}`,
						label: `${join.label} › ${d.label}`,
						group: join.label,
						hint: d.type,
					}));
			});
	return [...mine, ...joined];
}
