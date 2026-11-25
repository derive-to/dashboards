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
 * The operator a control allows for values of one polarity and count: equals or notEquals for one
 * (in or notIn when that is all it has), in or notIn for several; undefined when it has none.
 * Every value pick the bar makes goes through here, so it never sends an operator the control
 * does not list.
 */
export function valueOp(control: FilterControl, negative: boolean, count: number): Op | undefined {
	const [one, many]: [Op, Op] = negative ? ["notEquals", "notIn"] : ["equals", "in"];
	if (count > 1) return control.ops.includes(many) ? many : undefined;
	if (control.ops.includes(one)) return one;
	return control.ops.includes(many) ? many : undefined;
}

/** Values as a pick the control allows; undefined when it cannot say this. */
export function valuePick(
	control: FilterControl,
	negative: boolean,
	values: readonly Primitive[],
): ValuePick | undefined {
	const op = valueOp(control, negative, values.length);
	return op === undefined ? undefined : { op, values };
}

/** "None" as a pick (notSet), or "is not None" (set); undefined when the control lacks it. */
export function nonePick(control: FilterControl, negative: boolean): ValuePick | undefined {
	const op: Op = negative ? "set" : "notSet";
	return control.ops.includes(op) ? { op, values: [] } : undefined;
}

/** Whether a control takes more than one value at once for this polarity. */
export const takesMany = (control: FilterControl, negative: boolean) =>
	control.multi && valueOp(control, negative, 2) !== undefined;

/** Whether a control can say the other of "is" and "is not" for a pick as it stands. */
export function canFlip(control: FilterControl, pick: ValuePick): boolean {
	const negative = !isNegative(pick.op);
	return isNone(pick)
		? nonePick(control, negative) !== undefined
		: valuePick(control, negative, pick.values) !== undefined;
}

/** The next pick after a value is toggled: None stands alone, and a value replaces it. A change
 * the control cannot express leaves the pick as it was. */
export function toggled(
	control: FilterControl,
	pick: ValuePick | undefined,
	value: Primitive,
): ValuePick | undefined {
	const chosen = chosenOf(pick);
	const negative = pick !== undefined && isNegative(pick.op);
	if (value === null)
		return chosen.includes(null) ? undefined : (nonePick(control, negative) ?? pick);
	const values = chosen.filter((v) => v !== null);
	const next = values.includes(value)
		? values.filter((v) => v !== value)
		: takesMany(control, negative)
			? [...values, value]
			: [value];
	return next.length === 0 ? undefined : (valuePick(control, negative, next) ?? pick);
}

/** The same values with "is" turned to "is not", or back; unchanged where the control cannot. */
export const flipped = (control: FilterControl, pick: ValuePick, negative: boolean): ValuePick =>
	(isNone(pick) ? nonePick(control, negative) : valuePick(control, negative, pick.values)) ?? pick;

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
/** A filter that takes a number range: a number field, or a control that offers only ranges (and equals). */
export function isNumber(control: FilterControl, fields: Fields): boolean {
	const type = fields[control.id]?.type;
	if (type !== undefined) return NUMBER_TYPES.has(type);
	// Without a type from the model: ranges only make sense on numbers, with or without equals.
	const ranges = control.ops.some((op) => NUMBER_OPS.has(op));
	return ranges && control.ops.every((op) => NUMBER_OPS.has(op) || op === "equals");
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

/* ---------------------------------------------------------------- words */

/**
 * A value as the bar writes it: as stored. Its case is the data's: an id, an email or a code
 * with its first letter raised reads as a different value ("Price_1Q3M…" for "price_1Q3M…").
 */
export function defaultFormat(_control: Control, v: Primitive): string {
	if (v === null) return "None";
	if (v === "") return "Empty text";
	if (typeof v === "boolean") return v ? "Yes" : "No";
	return String(v);
}

export const listText = (
	control: Control,
	values: readonly Primitive[],
	format: (c: Control, v: Primitive) => string = defaultFormat,
) => values.map((v) => format(control, v)).join(", ");
