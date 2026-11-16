// Numbers for the bar: what a pick says, quick picks from buckets, and typed bounds as picks.
import type { Op } from "@derive-to/dashboards-core";
import type { ValuePick } from "./logic";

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

/** Why typed bounds are not a pick; each is a word in `FilterWords`. */
export type NumberProblem = "notNumbers" | "minOverMax" | "oneBound" | "bothBounds";

const typedNumber = (s: string): number | "blank" | "bad" => {
	if (s.trim() === "") return "blank";
	const n = Number(s);
	return Number.isFinite(n) ? n : "bad";
};

/** The first of these operators the control allows. */
const firstOf = (ops: readonly Op[], wanted: readonly (Op | undefined)[]) =>
	wanted.find((op): op is Op => op !== undefined && ops.includes(op));

/** One typed bound as a pick: from the minimum, or under the maximum, keeping `prefer` (the
 * operator it had) where the control allows it, so "> 2" edited to 3 stays strict. */
function oneSide(
	value: number,
	side: "min" | "max",
	ops: readonly Op[],
	prefer: Op | undefined,
): { pick?: ValuePick; problem?: NumberProblem } {
	const op =
		side === "min"
			? firstOf(ops, [prefer === "gt" || prefer === "gte" ? prefer : undefined, "gte", "gt"])
			: firstOf(ops, [prefer === "lt" || prefer === "lte" ? prefer : undefined, "lt", "lte"]);
	return op === undefined ? { problem: "bothBounds" } : { pick: { op, values: [value] } };
}

/** Both bounds as a range, where the control has between. */
function range(
	a: number,
	b: number,
	ops: readonly Op[],
): { pick?: ValuePick; problem?: NumberProblem } {
	if (!ops.includes("between")) return { problem: "oneBound" };
	return a > b ? { problem: "minOverMax" } : { pick: { op: "between", values: [a, b] } };
}

/**
 * Which boxes a control's operators give: a minimum, a maximum, or one exact value. An exact
 * value is the only box for an equals-only control, and the box for a pick that is already
 * "= 4" (`current`), so editing it keeps it exact.
 */
export function numberSides(ops: readonly Op[], current?: Op) {
	const min = ops.some((op) => op === "between" || op === "gte" || op === "gt");
	const max = ops.some((op) => op === "between" || op === "lt" || op === "lte");
	const exact = ops.includes("equals") && (current === "equals" || (!min && !max));
	return exact ? { min: false, max: false, exact } : { min, max, exact };
}

/**
 * Typed bounds as a pick (none when blank), or why they are not one. Only finite numbers count;
 * the operator is always one the control lists: between for both, a one-sided comparison for
 * one (the one it had, if any), equals for an exact value. `prefer` is the pick's operator before
 * the edit; a pick read into the boxes and applied unchanged comes back as itself.
 */
export function numberDraft(
	min: string,
	max: string,
	ops: readonly Op[] = ["between", "gte", "lt"],
	prefer?: Op,
): { pick?: ValuePick; problem?: NumberProblem } {
	const a = typedNumber(min);
	const b = typedNumber(max);
	if (a === "bad" || b === "bad") return { problem: "notNumbers" };
	if (a !== "blank" && numberSides(ops, prefer).exact)
		return { pick: { op: "equals", values: [a] } };
	if (a !== "blank" && b !== "blank") return range(a, b, ops);
	if (a !== "blank") return oneSide(a, "min", ops, prefer);
	return b === "blank" ? {} : oneSide(b, "max", ops, prefer);
}

/** A number pick as the boxes show it: an exact value and a minimum both fill the first box. */
export function numberBounds(pick?: ValuePick): { min: string; max: string } {
	if (pick === undefined) return { min: "", max: "" };
	const [a = "", b = ""] = pick.values.map(String);
	if (pick.op === "between") return { min: a, max: b };
	const first = pick.op === "gte" || pick.op === "gt" || pick.op === "equals";
	return first ? { min: a, max: "" } : { min: "", max: a };
}
