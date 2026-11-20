import { tapOpens } from "@derive-to/dashboards-react";
import { afterEach, describe, expect, it } from "vitest";
import { BarTile } from "../src/index";
import { draw, monthly, press, recordingDrill } from "./draw";

// The touch model is one rule every chart kit reads (`tapOpens` in the React kit): a finger's
// first tap on a mark shows its value, a second tap on that mark opens it, and a mouse or a key
// opens at once (docs/react.md, "On phones a tap shows the value first").

let drawn: ReturnType<typeof draw> | undefined;
afterEach(() => {
	drawn?.done();
	drawn = undefined;
});

/** Every tap the rule can be asked about: finger, moved, shown. */
const TAPS = [false, true].flatMap((finger) =>
	[false, true].flatMap((moved) => [false, true].map((shown) => ({ finger, moved, shown }))),
);

/** The bars drawn, found again each time: a bar is drawn anew when it is ringed. */
const bars = () => [...(drawn?.host.querySelectorAll(".recharts-bar-rectangle path") ?? [])];
const tap = (at: number, pointer: "touch" | "mouse") => {
	const bar = bars()[at];
	if (bar === undefined) throw new Error("No bar drawn there.");
	press(bar, pointer);
};

describe("the touch model", () => {
	it("opens on a mouse or a key at once, and on a finger only for the mark it showed, not dragged", () => {
		expect(TAPS.filter((t) => tapOpens(t))).toEqual([
			...TAPS.filter((t) => !t.finger),
			{ finger: true, moved: false, shown: true },
		]);
	});
});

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
});
