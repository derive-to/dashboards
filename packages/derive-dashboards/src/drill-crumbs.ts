import {
	type DrillCrumb,
	type DrillStep,
	resultColumns,
	type Selection,
} from "@derive-to/dashboards-core";
import type { Opened } from "./drill-open";

/** A field's label as a column of the tile would read it. */
function fieldLabel(o: Opened, member: string): string {
	const columns = resultColumns(o.x.rt.options.model, {
		...o.x.query,
		dimensions: [{ id: "d1", member }],
	});
	return columns.find((c) => c.id === "d1")?.label ?? member;
}

/** One step as a breadcrumb: its fields and its values; a time point with its grain. */
function crumbOf(o: Opened, step: DrillStep): DrillCrumb {
	if ("bucket" in step) {
		const { member, from, grain } = step.bucket;
		return {
			label: fieldLabel(o, member),
			value: from,
			kind: "time",
			...(grain === undefined ? {} : { grain }),
		};
	}
	if ("other" in step)
		return {
			label: step.other.members.map((m) => fieldLabel(o, m)).join(" · "),
			value: null,
			kind: "other",
		};
	if ("search" in step)
		return { label: fieldLabel(o, step.search.member), value: step.search.text, kind: "search" };
	const [only] = step.group;
	const value =
		step.group.length === 1 && only !== undefined
			? only.value
			: step.group.map((g) => String(g.value)).join(" · ");
	return {
		label: step.group.map((g) => fieldLabel(o, g.member)).join(" · "),
		value,
		kind: "group",
	};
}

/** One selection as a breadcrumb: its one step, its steps as parts, or a total. */
function selectionCrumb(o: Opened, selection: Selection): DrillCrumb {
	const previous = selection.previous === true ? { previous: true as const } : {};
	const parts = selection.steps.map((step) => crumbOf(o, step));
	const [only] = parts;
	if (only === undefined) return { label: "", value: null, kind: "total", ...previous };
	if (parts.length === 1) return { ...only, ...previous };
	const shown = parts.filter((p) => p.kind !== "search");
	const [head] = shown;
	if (shown.length === 1 && head !== undefined) return { ...head, parts, ...previous };
	return {
		label: shown.map((p) => p.label).join(" · "),
		value: null,
		kind: "group",
		parts,
		...previous,
	};
}

/** The path as breadcrumbs, one per selection, in order. */
export const crumbs = (o: Opened): DrillCrumb[] => o.selections.map((s) => selectionCrumb(o, s));
