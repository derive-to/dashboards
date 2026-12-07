import { expect, it } from "vitest";
import { fittingTitle } from "../src/builder/labels";

// The title a widget takes until one is typed: English by default, the host's words where given.

const query = {
	source: "actions",
	measures: [{ id: "m1", measure: "actions.count", label: "Actions" }],
	dimensions: [{ id: "d1", member: "actions.channel", label: "Channel" }],
	time: { dimension: "actions.created", range: { last: 7, unit: "day" }, grain: "week" },
} as const;

it("reads in English where the host gives no words", () => {
	expect(fittingTitle({ sources: [] }, query as never)).toBe("Actions by channel per week");
});

it("reads in the host's words where it gives them", () => {
	const titleOf = (p: { measures: readonly string[]; groups: readonly string[]; grain?: string }) =>
		`${p.groups.join("・")}別の${p.measures.join("・")}（${String(p.grain)}）`;
	expect(fittingTitle({ sources: [], titleOf }, query as never)).toBe("channel別のActions（week）");
});
