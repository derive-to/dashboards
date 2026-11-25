import type { DrillState } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { followed, markOf, type Opened, withOpened } from "../src/drill/opened-mark";

// The mark a drill opened from is that drill's alone. Checked on every pair of a small world of
// drills: two tiles, three first steps (two rows and the whole tile), one and two steps deep.

const WIDGETS = ["a", "b"] as const;
const FIRSTS = [["status#0"], ["status#1"], []] as const;
const DEEPER = [[], ["team#0"]] as const;

const drill = (widgetId: string, path: readonly string[]): DrillState => ({
	origin: { kind: "dashboard", dashboardId: "d", widgetId, picks: {} },
	execution: "exec",
	path: [...path],
	view: { by: "breakdown" },
});

/** Every drill of the world. */
const WORLD = WIDGETS.flatMap((widgetId) =>
	FIRSTS.flatMap((first) => DEEPER.map((rest) => drill(widgetId, [...first, ...rest]))),
);

const NONE: readonly Opened[] = [];
const ROW = { row: 1 } as const;
const clicked = drill("a", ["status#1"]);
/** The same drill as the server writes it back: its first step sealed. */
const sealed = drill("a", ["sealed:xyz"]);

const firstOf = (state: DrillState) => state.path[0] ?? "";
const sameMark = (one: DrillState, other: DrillState) =>
	one.origin.kind === "dashboard" &&
	other.origin.kind === "dashboard" &&
	one.origin.widgetId === other.origin.widgetId &&
	firstOf(one) === firstOf(other);

describe("the mark a drill was opened from", () => {
	it("is the mark of the drill a click opened, and of no drill of another row or tile", () => {
		const kept = withOpened(NONE, clicked, ROW);
		// Its mark for the drills of the clicked row, one and two steps deep, and for no other.
		const marked = WORLD.filter((state) => markOf(kept, state) !== undefined);
		expect(marked).toEqual(WORLD.filter((state) => sameMark(state, clicked)));
		expect(marked.map((state) => markOf(kept, state)?.mark)).toEqual(marked.map(() => ROW));
	});

	it("is no mark for a drill opened from none: a link, the tile's Rows button", () => {
		expect(WORLD.filter((state) => markOf(withOpened(NONE, state), state) !== undefined)).toEqual(
			[],
		);
		expect(markOf(NONE)).toBeUndefined();
	});

	it("stays with its drill when the server seals the click, as clicked and as sealed", () => {
		const kept = followed(withOpened(NONE, clicked, ROW), clicked, sealed);
		expect([markOf(kept, clicked)?.mark, markOf(kept, sealed)?.mark]).toEqual([ROW, ROW]);
		// A step deeper is the same mark's drill; another row's drill, reached by Back, is not.
		expect(markOf(kept, drill("a", ["sealed:xyz", "team#0"]))?.mark).toBe(ROW);
		expect(markOf(kept, drill("a", ["sealed:other"]))).toBeUndefined();
	});

	it("is the same thing each time it is asked for, so a tile told of it is not told again", () => {
		const kept = withOpened(NONE, clicked, ROW);
		expect(markOf(followed(kept, clicked, sealed), sealed)).toBe(markOf(kept, clicked));
	});

	it("follows no move another way: a drill the panel did not come from changes nothing", () => {
		const kept = withOpened(NONE, clicked, ROW);
		expect(WORLD.map((to) => followed(kept, drill("b", ["status#0"]), to))).toEqual(
			WORLD.map(() => kept),
		);
	});

	it("is not the whole tile's: a step back to the tile's total is of no mark", () => {
		const whole = drill("a", []);
		const kept = followed(withOpened(NONE, clicked, ROW), clicked, whole);
		expect(markOf(kept, whole)).toBeUndefined();
	});

	it("is found again by Back, after another mark of the tile was opened in between", () => {
		const other = drill("a", ["status#0"]);
		const kept = withOpened(withOpened(NONE, clicked, ROW), other, { row: 0 });
		expect([markOf(kept, other)?.mark, markOf(kept, clicked)?.mark]).toEqual([{ row: 0 }, ROW]);
	});

	it("keeps the latest mark for a drill clicked twice, and only so many drills' marks", () => {
		const twice = withOpened(withOpened(NONE, clicked, { row: 0 }), clicked, ROW);
		expect([twice.length, markOf(twice, clicked)?.mark]).toEqual([1, ROW]);
		const many = Array.from({ length: 40 }, (_, i) => drill("a", [`status#${String(i)}`]));
		const kept = many.reduce((all, state, i) => withOpened(all, state, { row: i }), NONE);
		expect(kept.length).toBeLessThan(40);
		expect(markOf(kept, many.at(-1))?.mark).toEqual({ row: 39 });
	});
});
