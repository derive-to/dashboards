import type { DrillAnswer, DrillState, DrillView } from "@derive-to/dashboards-core";
import {
	bucketWithin,
	type DrillCrumb,
	type DrillStep,
	type ResolvedRange,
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

/**
 * One step as a breadcrumb: its fields and its values; a time point with its grain and the part
 * of it the window reads (`range`), so the panel says "so far" of a week still running.
 */
function crumbOf(o: Opened, step: DrillStep, range: ResolvedRange | undefined): DrillCrumb {
	if ("bucket" in step) {
		const { member, from, to, grain } = step.bucket;
		return {
			label: fieldLabel(o, member),
			value: from,
			kind: "time",
			...(grain === undefined ? {} : { grain }),
			bucket: bucketWithin({ from, to }, range),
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
	const range = selection.previous === true ? o.pinned.compare : o.pinned.range;
	const parts = selection.steps.map((step) => crumbOf(o, step, range));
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

/**
 * What of a receipt a viewer who did not draw the link may read: a fixed list, so a field added
 * to receipts later is held back until it is listed here. The filter (it states the drill's
 * steps, an Other step's kept names among them) and the query's hash are never on it.
 */
const OPENER_RECEIPT = new Set([
	"provider",
	"trust",
	"sources",
	"answeredBy",
	"cache",
	"range",
	"calendar",
	"dataThrough",
	"computedAt",
	"consistency",
	"durationMs",
	"rowsReturned",
	"coverage",
	"warnings",
]);

/** A value with every receipt in it cut to what the opener may read. */
function openerReceipts(value: unknown): unknown {
	if (Array.isArray(value)) return value.map((v) => openerReceipts(v));
	if (typeof value !== "object" || value === null) return value;
	return Object.fromEntries(
		Object.entries(value).map(([k, v]: [string, unknown]) => {
			if (k !== "receipt" || typeof v !== "object" || v === null) return [k, openerReceipts(v)];
			return [k, Object.fromEntries(Object.entries(v).filter(([key]) => OPENER_RECEIPT.has(key)))];
		}),
	);
}

/**
 * A drill's answer as a viewer who did not draw its link may read it: a receipt's filter states
 * the drill's steps, and an Other step names the groups it leaves out, which may be groups this
 * viewer's row rules hide. So for them each receipt carries only the fields listed as safe; the
 * rows and counts are already theirs.
 */
export function forOpener(answer: DrillAnswer, foreign: boolean): DrillAnswer {
	if (!foreign) return answer;
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the allowlist removes only private receipt fields
	const trimmed = openerReceipts(answer) as DrillAnswer;
	return trimmed.view.by === "comparison"
		? { ...trimmed, view: { ...trimmed.view, foreign: true } }
		: trimmed;
}

/** Keep only the navigation history for the steps this viewer can still open. */
export function normalizedDrillState(
	state: DrillState,
	path: Opened["path"],
	view: DrillView,
): DrillState {
	const { views, ...rest } = state;
	const kept = views?.slice(0, Math.max(0, path.length - 1));
	return { ...rest, path, view, ...(kept !== undefined && kept.length > 0 && { views: kept }) };
}
