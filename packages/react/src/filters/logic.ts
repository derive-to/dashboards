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
/** The values a pick shows as chosen: None stands for itself. */
export const chosenOf = (pick: ValuePick | undefined): readonly Primitive[] =>
	pick === undefined ? [] : isNone(pick) ? [null] : pick.values;

/**
 * Whether a control can say "is not" for a pick: a value pick needs notEquals or notIn among its
 * operators, a None pick needs set ("has any value"). The bar offers only what the control allows.
 */
export function canFlip(control: FilterControl, pick: ValuePick): boolean {
	if (isNone(pick)) return control.ops.includes("set") && control.ops.includes("notSet");
	return control.ops.includes("notEquals") || control.ops.includes("notIn");
}

/** "None" as a pick, "is not None" only where the control allows `set`. */
export const nonePick = (control: FilterControl, negative: boolean): ValuePick => ({
	op: negative && control.ops.includes("set") ? "set" : "notSet",
	values: [],
});

/** Values as a pick with an operator the control allows: in or notIn for several, if it can. */
export function valuePick(
	control: FilterControl,
	negative: boolean,
	values: readonly Primitive[],
): ValuePick {
	const many = values.length > 1;
	const neg = negative && canFlip(control, { op: "equals", values });
	if (neg) return { op: many && control.ops.includes("notIn") ? "notIn" : "notEquals", values };
	return { op: many && control.ops.includes("in") ? "in" : "equals", values };
}

/** Whether a control takes more than one value at once for this polarity. */
const takesMany = (control: FilterControl, negative: boolean) =>
	control.multi && control.ops.includes(negative ? "notIn" : "in");

/** The next pick after a value is toggled: None stands alone, and a value replaces it. */
export function toggled(
	control: FilterControl,
	pick: ValuePick | undefined,
	value: Primitive,
): ValuePick | undefined {
	const chosen = chosenOf(pick);
	const negative = pick !== undefined && isNegative(pick.op);
	if (value === null) return chosen.includes(null) ? undefined : nonePick(control, negative);
	const values = chosen.filter((v) => v !== null);
	const next = values.includes(value)
		? values.filter((v) => v !== value)
		: takesMany(control, negative)
			? [...values, value]
			: [value];
	return next.length === 0 ? undefined : valuePick(control, negative, next);
}

/** The same values with "is" turned to "is not", or back, where the control allows it. */
export const flipped = (control: FilterControl, pick: ValuePick, negative: boolean): ValuePick =>
	isNone(pick) ? nonePick(control, negative) : valuePick(control, negative, pick.values);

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

/** What a change removed: the labels, and whether it cleared every filter; undefined if none. */
export function removedOf(
	controls: readonly Control[],
	before: Picks,
	after: Picks,
): { labels: string[]; cleared: boolean } | undefined {
	const removed = Object.keys(before).filter((id) => after[id] === undefined);
	if (removed.length === 0) return undefined;
	const labels = removed.map((id) => controls.find((c) => c.id === id)?.label ?? id);
	return { labels, cleared: Object.keys(after).length === 0 && removed.length > 1 };
}

/** What a change did, in English words, for an Undo line; undefined when nothing was removed. */
export function changeText(
	controls: readonly Control[],
	before: Picks,
	after: Picks,
): string | undefined {
	const removed = removedOf(controls, before, after);
	if (removed === undefined) return undefined;
	if (removed.cleared) return "Filters cleared";
	const { labels } = removed;
	return `${labels.join(", ")} filter${labels.length > 1 ? "s" : ""} removed`;
}

/* ---------------------------------------------------------------- numbers */

export const unitText = (unit: string) => (unit === "" ? "" : ` ${unit}`);

const NUMBER_SIGN: Partial<Record<Op, string>> = {
	equals: "=",
	gte: "≥",
	gt: ">",
	lt: "<",
	lte: "≤",
};

/** A number pick as a chip says it: "2–8 h", "≥ 2 h", "> 2 h", "< 8 h", "≤ 8 h", "= 4 h". */
export function numberText(pick: ValuePick, unit: string): string {
	const [a, b] = pick.values;
	const u = unitText(unit);
	if (pick.op === "between") return `${String(a)}–${String(b)}${u}`;
	return `${NUMBER_SIGN[pick.op] ?? pick.op} ${String(a)}${u}`;
}

/** A quick pick from the model's buckets: under the first edge, between them, from the last. */
export type NumberPreset = {
	kind: "under" | "between" | "over";
	lo: number;
	hi: number;
	pick: ValuePick;
	/** In English; a bar shows its own words. */
	label: string;
};

/** The quick picks a number field's buckets give, for the operators the control allows. */
export function numberPresets(
	edges: readonly number[],
	unit: string,
	ops: readonly Op[] = ["lt", "between", "gte"],
): NumberPreset[] {
	const [lo, hi] = edges;
	if (lo === undefined || hi === undefined) return [];
	const u = unitText(unit);
	const all: NumberPreset[] = [
		{ kind: "under", lo, hi, pick: { op: "lt", values: [lo] }, label: `Under ${String(lo)}${u}` },
		{
			kind: "between",
			lo,
			hi,
			pick: { op: "between", values: [lo, hi] },
			label: `${String(lo)} to ${String(hi)}${u}`,
		},
		{ kind: "over", lo, hi, pick: { op: "gte", values: [hi] }, label: `${String(hi)}${u} or more` },
	];
	return all.filter((p) => ops.includes(p.pick.op));
}

/** Why a typed min and max are not a range; each is a word in `FilterWords`. */
export type NumberProblem = "notNumbers" | "minOverMax" | "oneBound";

const typedNumber = (s: string): number | "blank" | "bad" => {
	if (s.trim() === "") return "blank";
	const n = Number(s);
	return Number.isFinite(n) ? n : "bad";
};

/**
 * A min and max typed by hand, as a pick (none when both are blank), or why it is not one. Only
 * finite numbers count, and a range needs `between` among the control's operators.
 */
export function numberDraft(
	min: string,
	max: string,
	ops: readonly Op[] = ["between", "gte", "lt"],
): { pick?: ValuePick; problem?: NumberProblem } {
	const a = typedNumber(min);
	const b = typedNumber(max);
	if (a === "bad" || b === "bad") return { problem: "notNumbers" };
	if (a !== "blank" && b !== "blank") {
		if (!ops.includes("between")) return { problem: "oneBound" };
		return a > b ? { problem: "minOverMax" } : { pick: { op: "between", values: [a, b] } };
	}
	return oneSide(a, b, ops);
}

/** One typed bound as a pick: at least the minimum, or under the maximum; none when both blank. */
function oneSide(
	a: number | "blank",
	b: number | "blank",
	ops: readonly Op[],
): { pick?: ValuePick } {
	if (a !== "blank") return { pick: { op: ops.includes("gte") ? "gte" : "gt", values: [a] } };
	if (b !== "blank") return { pick: { op: ops.includes("lt") ? "lt" : "lte", values: [b] } };
	return {};
}

/** Which bounds a control's operators let someone type. */
export const numberSides = (ops: readonly Op[]) => ({
	min: ops.some((op) => op === "between" || op === "gte" || op === "gt"),
	max: ops.some((op) => op === "between" || op === "lt" || op === "lte"),
});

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
