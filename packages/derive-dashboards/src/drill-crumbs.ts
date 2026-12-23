import type { DrillAnswer, DrillState, DrillView } from "@derive-to/dashboards-core";
import {
	bucketWithin,
	type DrillCrumb,
	type DrillStep,
	type ResolvedRange,
	type ResultColumn,
	resultColumns,
	type Selection,
} from "@derive-to/dashboards-core";
import { namesRead } from "./drill-access";
import type { Opened } from "./drill-open";
import { namesOf } from "./labels";

/** A field as a column of the tile would hold it. */
function fieldColumn(o: Opened, member: string): ResultColumn | undefined {
	const columns = resultColumns(o.x.rt.options.model, {
		...o.x.query,
		dimensions: [{ id: "d1", member }],
	});
	return columns.find((c) => c.id === "d1");
}

/** A field's label as a column of the tile would read it. */
const fieldLabel = (o: Opened, member: string): string => fieldColumn(o, member)?.label ?? member;

/** One field of a step and its value as people read it. */
type Field = Pick<DrillCrumb, "label" | "value" | "instant">;

/** One field of a group step as it was sealed: the member and its value. */
type Grouped = Extract<DrillStep, { group: unknown }>["group"][number];

/**
 * One field of a group step: its label, and its value, where one shown as another (a sheet's id)
 * reads as its name. A time field's value is a moment, and says so: the page writes it in the
 * dashboard's zone, where the text of it sent here is not for reading.
 */
function groupField(o: Opened, g: Grouped, names: Names): Field {
	const column = fieldColumn(o, g.member);
	const named = typeof g.value === "string" ? names.get(g.member)?.[g.value] : undefined;
	return {
		label: column?.label ?? g.member,
		value: named ?? g.value,
		...(column?.type === "time" && { instant: true as const }),
	};
}

/**
 * A step over some fields as a breadcrumb. One field is that field and its value. Several (a row
 * of a tile grouped by two or more) are listed as parts, each with its own value, so the page
 * names each as its field reads: an empty one by its field ("No coupon"), a number or a flag in
 * the reader's words. Joined into one text here, an empty value read "null".
 */
export function groupCrumb(fields: readonly Field[]): DrillCrumb {
	const [only] = fields;
	if (fields.length === 1 && only !== undefined) return { ...only, kind: "group" };
	return {
		label: fields.map((field) => field.label).join(" · "),
		value: null,
		kind: "group",
		parts: fields.map((field) => ({ ...field, kind: "group" })),
	};
}

/** When the answer the drill is of was read, which a bucket still running stops at. */
const drawnAt = ({ pinned, x }: Opened): Date =>
	pinned.now === undefined ? x.now : new Date(pinned.now);

/**
 * One step as a breadcrumb: its fields and its values; a time point with its grain and the part
 * of it the window reads (`range`), so the panel says "so far" of a week still running.
 */
function crumbOf(
	o: Opened,
	step: DrillStep,
	range: ResolvedRange | undefined,
	names: Names,
): DrillCrumb {
	if ("bucket" in step) {
		const { member, from, to, grain } = step.bucket;
		return {
			label: fieldLabel(o, member),
			value: from,
			kind: "time",
			...(grain === undefined ? {} : { grain }),
			bucket: bucketWithin({ from, to }, range, drawnAt(o)),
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
	return groupCrumb(step.group.map((g) => groupField(o, g, names)));
}

/**
 * The steps of one selection as one breadcrumb: its one step, its steps as parts, or a total.
 * A crumb's parts are one level deep, so a step over several fields gives its fields as the
 * selection's own parts, beside the other steps, never as parts inside a part.
 */
export function selectionOf(steps: readonly DrillCrumb[]): DrillCrumb {
	const [only] = steps;
	if (only === undefined) return { label: "", value: null, kind: "total" };
	if (steps.length === 1) return only;
	const parts = steps.flatMap((step) => step.parts ?? [step]);
	const shown = parts.filter((p) => p.kind !== "search");
	const [head] = shown;
	if (shown.length === 1 && head !== undefined) return { ...head, parts };
	return { label: shown.map((p) => p.label).join(" · "), value: null, kind: "group", parts };
}

/**
 * One selection as a breadcrumb, marked when it is of the period before. A time step reads the
 * part of its bucket that selection's own window covers.
 */
function selectionCrumb(o: Opened, selection: Selection, names: Names): DrillCrumb {
	const range = selection.previous === true ? o.pinned.compare : o.pinned.range;
	const crumb = selectionOf(selection.steps.map((step) => crumbOf(o, step, range, names)));
	return selection.previous === true ? { ...crumb, previous: true } : crumb;
}

/** By member, the names of the values of the path's steps that are shown as another field. */
type Names = ReadonlyMap<string, Readonly<Record<string, string>>>;

/** The names the path's grouped values read as, read under the drill's own viewer and lock. */
async function pathNames(o: Opened): Promise<Names> {
	const grouped = o.selections.flatMap((s) =>
		s.steps.flatMap((step) => ("group" in step ? step.group : [])),
	);
	const values = Map.groupBy(grouped, (g) => g.member);
	const { model } = o.x.rt.options;
	const read = await Promise.all(
		[...values].map(async ([member, steps]) => {
			const at = { source: o.x.query.source, member, keys: steps.map((g) => g.value) };
			return [member, await namesOf(model, at, namesRead(o))] as const;
		}),
	);
	return new Map(read.flatMap(([m, n]) => (n === undefined ? [] : [[m, n] as const])));
}

/** The path as breadcrumbs, one per selection, in order, each value as people read it. */
export async function crumbs(o: Opened): Promise<DrillCrumb[]> {
	const names = await pathNames(o);
	return o.selections.map((s) => selectionCrumb(o, s, names));
}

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
