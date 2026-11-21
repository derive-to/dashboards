import type { Op, Primitive } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { filterRules as r } from "../src/index";

/** Every subset of a list, the empty one included. */
const subsets = <T,>(items: readonly T[]): T[][] =>
	items.reduce<T[][]>((all, x) => all.concat(all.map((s) => s.concat([x]))), [[]]);

const LIST_OPS: Op[] = ["equals", "in", "notEquals", "notIn", "set", "notSet"];
const NUMBER_OPS: Op[] = ["between", "gte", "gt", "lt", "lte", "equals"];
const VALUES: Primitive[] = ["a", "b", "c", null];
const CONTROLS = subsets(LIST_OPS).flatMap((ops) =>
	[false, true].map(
		(multi): r.FilterControl => ({
			id: "f",
			label: "Field",
			kind: "filter",
			member: "t.f",
			ops,
			values: ["a", "b", "c"],
			multi,
		}),
	),
);

/** The picks one step from `pick`: each value toggled, and each way flipped. */
function nextPicks(control: r.FilterControl, pick: r.ValuePick | undefined) {
	const toggles = VALUES.map((v) => r.toggled(control, pick, v));
	const flips = pick === undefined ? [] : [false, true].map((neg) => r.flipped(control, pick, neg));
	return [...toggles, ...flips];
}

/** Every pick reachable from nothing in a few steps of toggling and flipping. */
function reachable(control: r.FilterControl): r.ValuePick[] {
	const seen: r.ValuePick[] = [];
	let frontier: (r.ValuePick | undefined)[] = [undefined];
	for (let step = 0; step < 4; step++) {
		frontier = frontier.flatMap((pick) => nextPicks(control, pick));
		seen.push(...frontier.filter((p): p is r.ValuePick => p !== undefined));
	}
	return seen;
}

/** What is wrong with a pick for a control: an operator it lacks, or more values than it takes. */
function wrongs(control: r.FilterControl, pick: r.ValuePick): string[] {
	const out: string[] = [];
	if (!control.ops.includes(pick.op)) out.push(`${pick.op} not in [${control.ops.join(",")}]`);
	const one = pick.op === "equals" || pick.op === "notEquals";
	const many = r.takesMany(control, r.isNegative(pick.op));
	if ((one || !many) && pick.values.length > 1)
		out.push(`${pick.op} with ${String(pick.values.length)} values`);
	return out;
}

/** The menu's suggestion picks for a control, alone and merged into one already made. */
function suggestionPicks(control: r.FilterControl): r.ValuePick[] {
	const known = { f: VALUES };
	const suggestions = ["field a", "field not b", "c", "not none"].flatMap((query) =>
		r.suggest({ filters: [control], known, query }),
	);
	return suggestions.flatMap((s) => {
		const first = r.suggestionPick(s, {}) as r.ValuePick | undefined;
		const merged = r.suggestionPick(s, first === undefined ? {} : { f: first }) as
			| r.ValuePick
			| undefined;
		return [first, merged].filter((p): p is r.ValuePick => p !== undefined);
	});
}

/** The menu's "is not" suggestions for a control that cannot say "is not" for one value. */
function unsayable(control: r.FilterControl): string[] {
	if (r.valueOp(control, true, 1) !== undefined) return [];
	const known = { f: VALUES };
	return ["field not b", "not none"]
		.flatMap((query) => r.suggest({ filters: [control], known, query }))
		.filter((s) => s.kind === "value" && s.negative)
		.map(() => `is not from [${control.ops.join(",")}]`);
}

const TYPED: [string, string][] = [
	["2", ""],
	["", "8"],
	["2", "8"],
	["9", "2"],
];

/** Typed numbers whose pick uses an operator the control lacks, for every set of operators. */
function numberWrongs(): string[] {
	return subsets(NUMBER_OPS).flatMap((ops) =>
		TYPED.flatMap(([min, max]) =>
			[undefined, ...ops].flatMap((prefer) => {
				const op = r.numberDraft(min, max, ops, prefer).pick?.op;
				return op === undefined || ops.includes(op) ? [] : [`${op} from [${ops.join(",")}]`];
			}),
		),
	);
}

/** The pick after moving one populated box to `to`: the same operator with that value moved. */
function moved(pick: r.ValuePick, side: "min" | "max", to: number): r.ValuePick {
	if (pick.op !== "between") return { op: pick.op, values: [to] };
	return {
		op: "between",
		values: side === "min" ? [to, pick.values[1] ?? 0] : [pick.values[0] ?? 0, to],
	};
}

/**
 * A number pick read into the boxes and applied keeps its meaning: unchanged it comes back as
 * itself, and with any populated box moved it is the same comparison with that value moved.
 * Returns what does not hold, across every operator set.
 */
function numberRoundTrips(): string[] {
	return subsets(NUMBER_OPS).flatMap((ops) =>
		ops.flatMap((op) => {
			const pick: r.ValuePick = { op, values: op === "between" ? [2, 8] : [4] };
			const bounds = r.numberBounds(pick);
			const sides = (["min", "max"] as const).filter((side) => bounds[side] !== "");
			const cases = [
				{ typed: bounds, want: pick },
				...sides.map((side) => ({
					typed: { ...bounds, [side]: side === "min" ? "3" : "6" },
					want: moved(pick, side, side === "min" ? 3 : 6),
				})),
			];
			return cases.flatMap(({ typed, want }) => {
				const got = r.numberDraft(typed.min, typed.max, ops, op).pick;
				return JSON.stringify(got) === JSON.stringify(want)
					? []
					: [`${JSON.stringify(want)} in [${ops.join(",")}] → ${JSON.stringify(got)}`];
			});
		}),
	);
}

describe("every pick the rules make is one the control allows", () => {
	it("for value lists, across every set of operators, one value or many", () => {
		const bad = CONTROLS.flatMap((c) => reachable(c).flatMap((p) => wrongs(c, p)));
		expect(bad).toEqual([]);
	});

	it("for the menu's suggestions, merged into what is picked", () => {
		const bad = CONTROLS.flatMap((c) => suggestionPicks(c).flatMap((p) => wrongs(c, p)));
		expect(bad).toEqual([]);
	});

	it("and the menu suggests is not only where the control can say it", () => {
		expect(CONTROLS.flatMap((c) => unsayable(c))).toEqual([]);
	});

	it("for typed numbers, and a comparison keeps its kind through an edit", () => {
		expect(numberWrongs()).toEqual([]);
		expect(numberRoundTrips()).toEqual([]);
		expect(r.numberDraft("3", "", ["gt", "gte"], "gt").pick).toEqual({ op: "gt", values: [3] });
		expect(r.numberDraft("3", "", ["gt", "gte"]).pick).toEqual({ op: "gte", values: [3] });
		expect(r.numberDraft("2", "", ["between"]).problem).toBe("bothBounds");
		expect(r.numberDraft("4", "", ["equals"]).pick).toEqual({ op: "equals", values: [4] });
		expect(r.numberBounds({ op: "equals", values: [4] })).toEqual({ min: "4", max: "" });
	});
});
