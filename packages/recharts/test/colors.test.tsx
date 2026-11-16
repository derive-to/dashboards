import type { TileRendererProps } from "@derive-to/dashboards-react";
import { describe, expect, it } from "vitest";
import { dashOf, seriesColors } from "../src/parts";
import { OTHER_KEY, type Series } from "../src/series";

const column = { id: "m1", role: "measure" as const, label: "Tasks", type: "int" as const };
const series = (key: string, slot?: number): Series => ({
	key,
	label: key,
	column,
	axis: "left",
	...(slot === undefined ? {} : { slot }),
});
// SAFETY: `color` reads only the widget's display; the rest of a renderer's props is not needed.
const props = (display?: Record<string, unknown>) =>
	({ widget: { kind: "line", title: "", queries: {}, display } }) as unknown as TileRendererProps;

describe("a series' colour", () => {
	const colors = (list: readonly Series[], display?: Record<string, unknown>) =>
		seriesColors(props(display), list).map((painted) => painted.color);

	it("is its slot's, wherever it is drawn: a filter that removes a series repaints no other", () => {
		const [todo, done] = [series("todo", 0), series("done", 2)];
		expect(colors([todo, done])).toEqual(["var(--dd-series-1)", "var(--dd-series-3)"]);
		expect(colors([done])).toEqual(["var(--dd-series-3)"]);
	});

	it("stays apart from every other in its chart while the palette has a colour to spare", () => {
		// Two slots a palette apart would both be the first colour: the higher slot takes a free one.
		expect(colors([series("first", 0), series("seventh", 6)])).toEqual([
			"var(--dd-series-1)",
			"var(--dd-series-2)",
		]);
		// Whichever is drawn first, the lower slot keeps its own colour.
		expect(colors([series("seventh", 6), series("first", 0)])).toEqual([
			"var(--dd-series-2)",
			"var(--dd-series-1)",
		]);
		const six = [0, 1, 2, 3, 4, 11].map((slot) => series(`s${slot}`, slot));
		expect(new Set(colors(six)).size).toBe(6);
	});

	it("is shared only past the palette's six colours", () => {
		const seven = [0, 1, 2, 3, 4, 5, 6].map((slot) => series(`s${slot}`, slot));
		expect(colors(seven).at(-1)).toBe("var(--dd-series-1)");
	});

	it("is Other's grey for Other, and the widget's own colour when it names one", () => {
		expect(colors([series("done", 2), series(OTHER_KEY)])).toEqual([
			"var(--dd-series-3)",
			"var(--dd-other)",
		]);
		expect(colors([series("done", 2)], { colors: { done: "#0a0" } })).toEqual(["#0a0"]);
	});

	it("goes by where it is drawn for a series a host built with no slot", () => {
		expect(colors([series("a"), series("b")])).toEqual([
			"var(--dd-series-1)",
			"var(--dd-series-2)",
		]);
	});

	it("leaves the dash to where a line is drawn: the lines of one chart differ by dash, whatever their slots", () => {
		expect([0, 1, 2, 3].map((i) => dashOf(i))).toEqual([
			{},
			{ strokeDasharray: "6 4" },
			{ strokeDasharray: "2 3" },
			{ strokeDasharray: "10 3 2 3" },
		]);
	});
});
