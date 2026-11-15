// The filter bar's rules, apart from how it looks: picks, dates, numbers, words.
// Custom bars get them as `filterRules`, so they behave like the built-in one.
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

/* ---------------------------------------------------------------- picks */

const NEGATIVE = new Set<Op>(["notEquals", "notIn", "set"]);
export const isNegative = (op: Op) => NEGATIVE.has(op);
/** A pick on "None": the field is empty (notSet), or with "is not", has any value (set). */
export const isNone = (pick: ValuePick) => pick.op === "set" || pick.op === "notSet";
/** Whether a control offers "None": its operators include the null tests. */
export const offersNone = (control: FilterControl) => control.ops.includes("notSet");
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

/** Which of the four operator words (in `FilterWords`) a pick reads as. */
export type OpWord = "isWord" | "isNotWord" | "isAnyOf" | "isNoneOf";
export function opWord(negative: boolean, many: boolean): OpWord {
	if (negative) return many ? "isNoneOf" : "isNotWord";
	return many ? "isAnyOf" : "isWord";
}
/** A pick's operator word, "is any of" once it holds more than one value; `negative` asks for the flip. */
export const pickOpWord = (pick: ValuePick, negative = isNegative(pick.op)) =>
	opWord(negative, !isNone(pick) && pick.values.length > 1);

const NUMBER_TYPES = new Set(["number", "int", "decimal"]);
const NUMBER_OPS = new Set<Op>(["between", "gte", "gt", "lt", "lte"]);
/** A filter that takes a number range: a number field, or a control that only offers ranges. */
export function isNumber(control: FilterControl, fields: Fields): boolean {
	const type = fields[control.id]?.type;
	if (type !== undefined) return NUMBER_TYPES.has(type);
	return control.ops.length > 0 && control.ops.every((op) => NUMBER_OPS.has(op));
}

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

/** Why a typed min and max are not a range; each is a word in `FilterWords`. */
export type NumberProblem = "notNumbers" | "minOverMax";

const typedNumber = (s: string): number | "blank" | "bad" => {
	if (s.trim() === "") return "blank";
	const n = Number(s);
	return Number.isNaN(n) ? "bad" : n;
};

/** A min and max typed by hand, as a pick (none when both are blank), or why it is not one. */
export function numberDraft(
	min: string,
	max: string,
): { pick?: ValuePick; problem?: NumberProblem } {
	const a = typedNumber(min);
	const b = typedNumber(max);
	if (a === "bad" || b === "bad") return { problem: "notNumbers" };
	if (a !== "blank" && b !== "blank")
		return a > b ? { problem: "minOverMax" } : { pick: { op: "between", values: [a, b] } };
	if (a !== "blank") return { pick: { op: "gte", values: [a] } };
	if (b !== "blank") return { pick: { op: "lt", values: [b] } };
	return {};
}

/** A number pick as the min and max boxes show it. */
export function numberBounds(pick?: ValuePick): { min: string; max: string } {
	if (pick === undefined) return { min: "", max: "" };
	const [a = "", b = ""] = pick.values.map(String);
	if (pick.op === "between") return { min: a, max: b };
	return pick.op === "gte" || pick.op === "gt" ? { min: a, max: "" } : { min: "", max: a };
}

/* ---------------------------------------------------------------- words */

export function defaultFormat(_control: Control, v: Primitive): string {
	if (v === null) return "None";
	if (typeof v === "boolean") return v ? "Yes" : "No";
	const s = String(v);
	return s.length === 0 ? s : s[0]?.toUpperCase() + s.slice(1);
}

export const listText = (
	control: Control,
	values: readonly Primitive[],
	format: (c: Control, v: Primitive) => string = defaultFormat,
) => values.map((v) => format(control, v)).join(", ");
