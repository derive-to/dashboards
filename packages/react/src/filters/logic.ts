// The filter bar's rules, apart from how it looks: picks, words, dates, numbers, suggestions.
// The built-in bar and the shadcn registry bar both read these, so they behave the same.
import type {
	Control,
	DateRange,
	MetaMember,
	Op,
	Picks,
	Primitive,
} from "@derive-to/dashboards-core";

export type FilterControl = Extract<Control, { kind: "filter" }>;
export type DateControl = Extract<Control, { kind: "date_range" }>;
export type ValuePick = { op: Op; values: readonly Primitive[] };
export type RelativeRange = Extract<DateRange, { last: number }>;
export type Fields = Readonly<Record<string, MetaMember | undefined>>;

const NEGATIVE = new Set<Op>(["notEquals", "notIn", "set"]);
export const isNegative = (op: Op) => NEGATIVE.has(op);
/** A pick on "None": the field is empty (notSet), or with "is not", has any value (set). */
export const isNone = (pick: ValuePick) => pick.op === "set" || pick.op === "notSet";
/** Whether a control offers "None": its operators include the null tests. */
export const offersNone = (control: FilterControl) => control.ops.some((op) => op === "notSet");
export const nonePick = (negative: boolean): ValuePick => ({
	op: negative ? "set" : "notSet",
	values: [],
});
/** The values a pick shows as chosen: None stands for itself. */
export const chosenOf = (pick: ValuePick | undefined): readonly Primitive[] =>
	pick === undefined ? [] : isNone(pick) ? [null] : pick.values;

export function valuePick(negative: boolean, values: readonly Primitive[]): ValuePick {
	if (negative) return { op: values.length > 1 ? "notIn" : "notEquals", values };
	return { op: values.length > 1 ? "in" : "equals", values };
}

/** The next pick after a value is toggled: None stands alone, and a value replaces it. */
export function toggled(
	control: FilterControl,
	pick: ValuePick | undefined,
	value: Primitive,
): ValuePick | undefined {
	const chosen = chosenOf(pick);
	const negative = pick !== undefined && isNegative(pick.op);
	if (value === null) return chosen.includes(null) ? undefined : nonePick(negative);
	const values = chosen.filter((v) => v !== null);
	const next = values.includes(value)
		? values.filter((v) => v !== value)
		: control.multi
			? [...values, value]
			: [value];
	return next.length === 0 ? undefined : valuePick(negative, next);
}

/** The same values with "is" turned to "is not", or back. */
export const flipped = (pick: ValuePick, negative: boolean): ValuePick =>
	isNone(pick) ? nonePick(negative) : valuePick(negative, pick.values);

const NUMBER_TYPES = new Set(["number", "int", "decimal"]);
const NUMBER_OPS = new Set<Op>(["between", "gte", "gt", "lt", "lte"]);
/** A filter that takes a number range: a number field, or a control that only offers ranges. */
export function isNumber(control: FilterControl, fields: Fields): boolean {
	const type = fields[control.id]?.type;
	if (type !== undefined) return NUMBER_TYPES.has(type);
	return control.ops.length > 0 && control.ops.every((op) => NUMBER_OPS.has(op));
}

/* ---------------------------------------------------------------- dates */

const dayText = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const dayYearText = new Intl.DateTimeFormat(undefined, {
	month: "short",
	day: "numeric",
	year: "numeric",
});
const instantText = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
export const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/u;

/** A local date as a plain day, "2026-10-01". */
export const isoDay = (d: Date) =>
	`${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** A plain day ("2026-10-01") as a local date at noon, so no zone can move it. */
export const fromIsoDay = (s: string) => {
	const [y, m, d] = s.slice(0, 10).split("-").map(Number);
	return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12);
};
export const addDays = (d: Date, n: number) =>
	new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
export const sameDay = (a: Date, b: Date) => isoDay(a) === isoDay(b);

/** A relative range in words: "This month" runs to now, "Last month" is the whole one before. */
export function relativeLabel(r: RelativeRange): string {
	const units = `${String(r.last)} ${r.unit}s`;
	if (r.includeCurrent)
		return r.last === 1 ? (r.unit === "day" ? "Today" : `This ${r.unit}`) : `Last ${units}`;
	if (r.last === 1) return r.unit === "day" ? "Yesterday" : `Last ${r.unit}`;
	return `Previous ${units}`;
}

/** An explicit range of plain days, the excluded end shown as the last day included. */
export function explicitDays(r: Extract<DateRange, { from: string }>): { first: Date; last: Date } {
	return { first: fromIsoDay(r.from), last: addDays(fromIsoDay(r.to), -1) };
}
export const daysLabel = (first: Date, last: Date) =>
	`${dayText.format(first)} – ${dayYearText.format(last)}`;

/** A range in words. Plain days read as days; times with an offset are instants, in the viewer's clock. */
export function rangeLabel(r: DateRange): string {
	if (!("from" in r)) return relativeLabel(r);
	if (DAY_ONLY.test(r.from) && DAY_ONLY.test(r.to)) {
		const { first, last } = explicitDays(r);
		return daysLabel(first, last);
	}
	return `${instantText.format(new Date(r.from))} – ${instantText.format(new Date(r.to))}`;
}

/** The days a calendar pick sends: plain days, the end excluded, read by the server in the dashboard's zone. */
export const daysPick = (first: Date, last: Date): DateRange => ({
	from: isoDay(first),
	to: isoDay(addDays(last, 1)),
});

/* ---------------------------------------------------------------- numbers */

export const unitText = (unit: string) => (unit === "" ? "" : ` ${unit}`);

export function numberText(pick: ValuePick, unit: string): string {
	const [a, b] = pick.values;
	const u = unitText(unit);
	if (pick.op === "between") return `${String(a)}–${String(b)}${u}`;
	if (pick.op === "gte" || pick.op === "gt") return `≥ ${String(a)}${u}`;
	return `< ${String(a)}${u}`;
}

/** The quick picks a number field's buckets give: under the first edge, between, from the last. */
export function numberPresets(
	edges: readonly number[],
	unit: string,
): { label: string; pick: ValuePick }[] {
	const [lo, hi] = edges;
	if (lo === undefined || hi === undefined) return [];
	const u = unitText(unit);
	return [
		{ label: `Under ${String(lo)}${u}`, pick: { op: "lt", values: [lo] } },
		{ label: `${String(lo)} to ${String(hi)}${u}`, pick: { op: "between", values: [lo, hi] } },
		{ label: `${String(hi)}${u} or more`, pick: { op: "gte", values: [hi] } },
	];
}

/** A min and max typed by hand, as a pick, or why it is not one. */
export function numberDraft(
	min: string,
	max: string,
): { pick?: ValuePick | undefined; problem?: string } {
	const a = min.trim() === "" ? undefined : Number(min);
	const b = max.trim() === "" ? undefined : Number(max);
	if ((a !== undefined && Number.isNaN(a)) || (b !== undefined && Number.isNaN(b)))
		return { problem: "Enter numbers only." };
	if (a !== undefined && b !== undefined)
		return a > b
			? { problem: "The minimum must be no more than the maximum." }
			: { pick: { op: "between", values: [a, b] } };
	if (a !== undefined) return { pick: { op: "gte", values: [a] } };
	if (b !== undefined) return { pick: { op: "lt", values: [b] } };
	return { pick: undefined };
}

/* ---------------------------------------------------------------- words */

export function defaultFormat(_control: Control, v: Primitive): string {
	if (v === null) return "None";
	if (typeof v === "boolean") return v ? "Yes" : "No";
	const s = String(v);
	return s.length === 0 ? s : s[0]?.toUpperCase() + s.slice(1);
}

export const opWords = (negative: boolean, many: boolean) =>
	negative ? (many ? "is none of" : "is not") : many ? "is any of" : "is";

export const listText = (
	control: Control,
	values: readonly Primitive[],
	format: (c: Control, v: Primitive) => string = defaultFormat,
) => values.map((v) => format(control, v)).join(", ");

/** What a change did, in words, for the Undo line; undefined when nothing was removed. */
export function changeText(
	controls: readonly Control[],
	before: Picks,
	after: Picks,
): string | undefined {
	const removed = Object.keys(before).filter((id) => after[id] === undefined);
	if (removed.length === 0) return undefined;
	if (Object.keys(after).length === 0 && removed.length > 1) return "Filters cleared";
	const names = removed.map((id) => controls.find((c) => c.id === id)?.label ?? id);
	return `${names.join(", ")} filter${names.length > 1 ? "s" : ""} removed`;
}

/* ---------------------------------------------------------------- the Filter menu */

/** Words that find the date control in the menu, besides its label. */
export const DATE_WORDS = ["date", "dates", "when", "time", "range"];

export type Suggestion =
	| { kind: "value"; control: FilterControl; value: Primitive; negative: boolean }
	| { kind: "date"; control: DateControl; range: RelativeRange };

/** What typed words could mean: "stat rev" → Status is Review, "last 90" → a date preset. */
export function suggest(
	filters: readonly FilterControl[],
	date: DateControl | undefined,
	known: Readonly<Record<string, readonly Primitive[]>>,
	query: string,
	format: (c: Control, v: Primitive) => string = defaultFormat,
	dateText: (r: RelativeRange) => string = relativeLabel,
): Suggestion[] {
	const words = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
	if (words.length === 0) return [];
	const out: Suggestion[] = [];
	if (date !== undefined) {
		const rest = words.filter(
			(w) => !DATE_WORDS.includes(w) && !date.label.toLowerCase().startsWith(w),
		);
		if (rest.length > 0)
			for (const r of date.presets) {
				const text = dateText(r).toLowerCase();
				if (rest.every((w) => text.includes(w)))
					out.push({ kind: "date", control: date, range: r });
			}
	}
	const negative = words.includes("not");
	const rest = words.filter((w) => w !== "not" && w !== "is");
	for (const control of filters) {
		const values = known[control.id] ?? [];
		const parts = control.label.toLowerCase().split(/\s+/u);
		const inLabel = (w: string) => parts.some((p) => p.startsWith(w));
		const valueWords = rest.some(inLabel) ? rest.filter((w) => !inLabel(w)) : rest;
		if (valueWords.length === 0) continue;
		for (const v of values) {
			if (v === null && !offersNone(control)) continue;
			const text = format(control, v).toLowerCase();
			if (valueWords.every((w) => text.includes(w)))
				out.push({ kind: "value", control, value: v, negative });
		}
	}
	return out.slice(0, 6);
}

/**
 * Whether every typed word is in a control's label ("proj team" finds Project team), or, for the
 * date control, is a date word.
 */
export function fieldMatches(control: Control, query: string): boolean {
	const words = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
	const label = control.label.toLowerCase();
	return words.every(
		(w) =>
			label.includes(w) ||
			(control.kind === "date_range" && DATE_WORDS.some((d) => d.startsWith(w))),
	);
}

/** The fields the menu offers for a query, the closest label first. */
export function matchingFields<C extends Control>(controls: readonly C[], query: string): C[] {
	const q = query.trim().toLowerCase();
	const rank = (c: C) => {
		const label = c.label.toLowerCase();
		return label === q ? 0 : label.startsWith(q) ? 1 : 2;
	};
	return controls
		.filter((c) => fieldMatches(c, query))
		.map((c, i) => ({ c, i, r: rank(c) }))
		.sort((x, y) => x.r - y.r || x.i - y.i)
		.map((x) => x.c);
}

/** The one pick the bar adds when a suggestion is chosen, merging into what is already picked. */
export function suggestionPick(s: Suggestion, picks: Picks): Picks[string] {
	if (s.kind === "date") return s.range;
	const had = picks[s.control.id] as ValuePick | undefined;
	if (s.value === null) return nonePick(s.negative);
	const values =
		had !== undefined && !isNone(had) && s.control.multi && isNegative(had.op) === s.negative
			? [...new Set([...had.values, s.value])]
			: [s.value];
	return valuePick(s.negative, values);
}
