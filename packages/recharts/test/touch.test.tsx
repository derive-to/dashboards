import { afterEach, describe, expect, it } from "vitest";
import { BarTile } from "../src/index";
import { draw, monthly, press, recordingDrill, segmented } from "./draw";

// The touch model is one rule every chart kit reads (`tapOpens` in the React kit, whose truth
// table is react/test/series.test.tsx's): a finger's first tap on a mark shows its value, a second
// tap on that mark opens it, and a mouse opens at once (docs/react.md, "On phones a tap shows the
// value first").

let drawn: ReturnType<typeof draw> | undefined;
afterEach(() => {
	drawn?.done();
	drawn = undefined;
});

/** The bars drawn, found again each time: a bar is drawn anew when it is ringed. */
const bars = () => [...(drawn?.host.querySelectorAll(".recharts-bar-rectangle path") ?? [])];
const tap = (at: number, pointer: "touch" | "mouse") => {
	const bar = bars()[at];
	if (bar === undefined) throw new Error("No bar drawn there.");
	press(bar, pointer);
};

/** A mouse's click on the drawn segment of Other, found by its grey. */
const clickOther = () => {
	const other = bars().find((bar) => bar.getAttribute("fill") === "var(--dd-other)");
	if (other === undefined) throw new Error("No Other segment drawn.");
	press(other, "mouse");
};

describe("a Recharts bar", () => {
	it("shows its value on a finger's first tap and opens on the second", () => {
		const drill = recordingDrill();
		drawn = draw(BarTile, { answer: monthly, drill });
		tap(0, "touch");
		expect(drill.opened).toEqual([]);
		// The bar a finger showed is ringed, as the keyboard's is.
		expect(bars()[0]?.getAttribute("class")).toContain("dd-chart-focus");
		// A tap on another bar shows that one instead.
		tap(1, "touch");
		expect(drill.opened).toEqual([]);
		tap(1, "touch");
		expect(drill.opened).toEqual([[1, "m1"]]);
	});

	it("opens on a mouse's first click", () => {
		const drill = recordingDrill();
		drawn = draw(BarTile, { answer: monthly, drill });
		tap(0, "mouse");
		expect(drill.opened).toEqual([[0, "m1"]]);
	});

	it("opens a clicked segment's own row with its line: Other's, not the total's", () => {
		const drill = recordingDrill();
		drawn = draw(BarTile, { answer: segmented, drill });
		clickOther();
		expect(drill.opened).toEqual([[1, "m1"]]);
	});
});
