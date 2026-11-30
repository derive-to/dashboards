import { describe, expect, it } from "vitest";
import {
	calendarChart,
	fillPaint,
	gridChart,
	measure,
	type Scene,
	type SceneNode,
} from "../src/index";
import { shadeKey } from "../src/marks/shade";
import { env, strengthIn, table } from "./helpers";

// A key to a shade is drawn once (`shadeKey`): a heat grid's legend and a calendar's key are its
// own drawing, at the grid's words and fills, so a key reads the same under every kind that
// shades by value, and its ramp has one set of numbers.

/** A legend's opening run: the least, the ramp's steps and frame, and the most; as `shadeKey` draws it for the same words, place and fills. */
function keyed(scene: Scene) {
	const legend = scene.nodes.filter((node) => node.part === "legend");
	const steps = legend.filter((node) => node.kind === "rect");
	const [least] = legend;
	const most = legend.find((node, i) => i > steps.length && node.kind === "text");
	if (least?.kind !== "text" || most?.kind !== "text") return { drawn: legend, owed: [] };
	// A step's fill is a tint, as a ramp is never a fade: a fade drawn differs from the tint owed.
	const fills = steps.map((step) => ({
		fill: { tint: fillPaint(step.fill), strength: strengthIn(step) },
	}));
	const owed: SceneNode[] = shadeKey(
		{
			words: [least.text, most.text],
			fill: (along) =>
				fills[Math.round(along * (fills.length - 1))] ?? { fill: { tint: "", strength: 0 } },
		},
		{ x: least.x, middle: least.y, measure: env.measure },
	);
	return { drawn: legend.slice(0, owed.length), owed };
}

describe("a key to a shade", () => {
	it("is the shade key's own drawing under a heat grid", () => {
		const scene = gridChart(
			{
				rows: [{ label: "North" }, { label: "South" }],
				columns: [{ label: "Q1" }, { label: "Q2" }, { label: "Q3" }],
				values: [
					[3, 9, 14],
					[21, 7, 30],
				],
			},
			{ measure: measure("Visits", { whole: true }) },
			{ ...env, width: 600 },
		);
		const { drawn, owed } = keyed(scene);
		expect(owed).toHaveLength(8);
		expect(drawn).toEqual(owed);
	});

	it("is the shade key's own drawing in a calendar's key", () => {
		const days = table([Array.from({ length: 60 }, (_v, i) => (i * 7) % 23)], { grain: "day" });
		const scene = calendarChart(days, {}, { ...env, width: 720, height: 300 });
		const { drawn, owed } = keyed(scene);
		expect(owed).toHaveLength(8);
		expect(drawn).toEqual(owed);
	});
});
