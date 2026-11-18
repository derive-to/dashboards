import { describe, expect, it } from "vitest";
import { planOf } from "../src/plan";
import { sameTable } from "../src/Reader";
import { tileEnv, tileProps } from "./answer-parts";
import { weekly, weeklyByStatus } from "./answers";

// The hidden table is most of a chart's elements. A chart that changes size is drawn again, and
// its table says the same words as before, so it is not made again: only a scene whose table
// would read differently makes a new one.

/** A line tile's scene for an answer at a width. */
function at(width: number, of = weekly) {
	const plan = planOf(tileProps(of, "line"), "line");
	if (plan === undefined) throw new Error("The answer has no value to draw.");
	return plan.draw(tileEnv({ width, height: 280 }));
}

/** Whether two tables would be made from the same words, one captioned "Tasks". */
const same = (a: ReturnType<typeof at>, b: ReturnType<typeof at>, caption = "Tasks") =>
	sameTable({ scene: a, caption }, { scene: b, caption: "Tasks" });

describe("the hidden table of a chart drawn again", () => {
	it("is the same table at another size: its words did not change", () => {
		expect(at(480)).not.toBe(at(520));
		expect(same(at(480), at(520))).toBe(true);
	});

	it("is another table when its values, its caption or its word for no value change", () => {
		expect(same(at(480), at(480, weeklyByStatus))).toBe(false);
		expect(same(at(480), at(480), "Hours")).toBe(false);
		const scene = at(480);
		expect(sameTable({ scene }, { scene, noValue: "–" })).toBe(false);
	});
});
