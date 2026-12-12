import { parseMemberId } from "@derive-to/dashboards-core";
import type { Meta } from "./labels";
import type { PickerOption, PickerVariant } from "./Picker";

type Measure = Meta["sources"][number]["measures"][number];

/** A measure's unit (USD, hours), where it has one: how it aggregates its name already says. */
export const measureHint = (m: Pick<Measure, "aggregate" | "unit"> & { label?: string }) =>
	// The unit a measure is counted in (USD, hours) is worth a word; how it aggregates the name says.
	m.unit === undefined || m.unit === "" ? undefined : m.unit;

/**
 * The measures of one thing: each statistic of a quantity the model names (`quantity`), in the
 * model's order, or the measure alone. A quantity the source has one statistic of is that one.
 */
export function statisticsOf(source: Meta["sources"][number], member: string): Measure[] {
	const measure = source.measures.find((m) => m.id === member);
	const label = measure?.quantity?.label;
	if (measure === undefined || label === undefined) return measure === undefined ? [] : [measure];
	return source.measures.filter((m) => m.quantity?.label === label && asksNothing(m));
}

/** A measure as a search finds it: its id, its label and any alias. */
const variantOf = (m: Measure): PickerVariant => ({
	id: m.id,
	label: m.label,
	...(m.aliases === undefined ? {} : { aliases: m.aliases }),
});

/**
 * A source's measures as rows: one per quantity, named for it, that picks its first statistic and
 * stands for the rest; any other measure is a row of its own.
 */
function rowsOf(source: Meta["sources"][number]): { row: PickerVariant; of: Measure[] }[] {
	const listed = source.measures.filter(asksNothing);
	const seen = new Set<string>();
	return listed.flatMap((m) => {
		const statistics = statisticsOf(source, m.id);
		const label = m.quantity?.label;
		if (label === undefined || statistics.length < 2) return [{ row: variantOf(m), of: [m] }];
		if (seen.has(label)) return [];
		seen.add(label);
		return [{ row: { id: m.id, label }, of: statistics }];
	});
}

/**
 * Every measure the viewer may use, grouped by source, with its unit. The statistics of one
 * quantity are one row; a search that names one picks it. Once a widget has a source, its
 * measures come first; another source's are marked as starting over, since one widget reads one
 * source. With none yet, the source with the most measures leads.
 */
export function measureOptions(meta: Meta, current?: string, startsNew = ""): PickerOption[] {
	const sources = meta.sources.toSorted((a, b) => {
		if (current !== undefined) return Number(b.name === current) - Number(a.name === current);
		return b.measures.length - a.measures.length;
	});
	return sources.flatMap((s) =>
		rowsOf(s).map(({ row, of }) => {
			const first = of[0];
			const hint = first === undefined ? undefined : measureHint(first);
			const away = current !== undefined && s.name !== current;
			return {
				...row,
				group: away ? `${s.label} · ${startsNew}` : s.label,
				...(hint === undefined ? {} : { hint }),
				...(of.length < 2 ? {} : { variants: of.map((m) => variantOf(m)) }),
			};
		}),
	);
}

/**
 * The same rows with every statistic a row of its own, under its own name ("Median wait"): for
 * a list with no menu on the measure to choose one from, as Explore's sentence has none.
 */
export const everyStatistic = (options: readonly PickerOption[]): PickerOption[] =>
	options.flatMap((o) => {
		const { variants, ...row } = o;
		return variants === undefined ? [o] : variants.map((v) => ({ ...row, ...v }));
	});

/**
 * Whether a member is one a picker can offer as it is: it takes no parameter. One that does (the
 * key of a field kept per tenant) needs a value the builder does not ask for yet.
 */
export const asksNothing = (m: { params?: object }) => m.params === undefined;

/** What a field is picked for: to split by, to filter by, or as the dates in Over time. */
export type FieldUse = "group" | "filter" | "time";

/** Shared eligibility for fields offered by the builder and new dashboards. */
export const eligibleField = (d: Measure, use: FieldUse) =>
	(d.type === "time") === (use === "time") &&
	asksNothing(d) &&
	(use !== "group" || d.drill !== false);

/**
 * The fields a query on `source` can use: its own, then each one-row join's
 * (`task.assignee.name`). Time fields are for Over time alone. A field the model keeps out of
 * Breakdown (`drill: false`) is no field to group by; it still filters.
 */
export function fieldOptions(meta: Meta, source: string, use: FieldUse = "filter"): PickerOption[] {
	const own = meta.sources.find((s) => s.name === source);
	if (own === undefined) return [];
	const time = use === "time";
	const fits = (d: Measure) => eligibleField(d, use);
	const mine = own.dimensions.filter(fits).map((d) => ({
		id: d.id,
		label: d.label,
		...(d.aliases === undefined ? {} : { aliases: d.aliases }),
		group: own.label,
		hint: d.type,
	}));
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
