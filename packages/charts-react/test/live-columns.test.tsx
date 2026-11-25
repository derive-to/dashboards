import {
	ENGLISH,
	flowChart,
	measure,
	stackChart,
	tableMeasure,
	type Words,
} from "@derive-to/dashboards-charts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Chart } from "../src/index";
import { readTable } from "../src/table";

// What a key reads out at a stop of a flow and of a stack, in the reader's own words: only the
// columns of the chart's table that apply to the stop (a flow's first node has no source, a
// path no share of all), and a column that applies with no value said as having none, in the
// words' "no value", never as its name alone.

afterEach(cleanup);

const env = { width: 600, height: 300, measure: tableMeasure };

const flow = flowChart(
	{
		links: [
			{ from: "started", to: "kept", value: 1300 },
			{ from: "started", to: "left", value: 2700 },
		],
		nodes: [
			{ key: "started", label: "Started cancel" },
			{ key: "kept", label: "Kept", tone: "good" },
			{ key: "left", label: "Left", tone: "bad" },
		],
	},
	{ measure: measure("Cancellations") },
	env,
);

const stack = stackChart(
	{
		rows: [{ label: "Growth" }, { label: "Starter" }],
		parts: [{ label: "Kept" }, { label: "Paused" }, { label: "Left" }],
		values: [
			[655, null, 402],
			[412, 138, 590],
		],
	},
	{ measure: measure("Sessions") },
	env,
);

/** What the live region says after these keys, on a chart drawn from this scene in these words. */
function said(scene: typeof flow, keys: readonly string[], words: Words = ENGLISH) {
	render(<Chart draw={() => scene} width={600} height={300} words={words} />);
	for (const key of keys) fireEvent.keyDown(screen.getByRole("group"), { key });
	return document.querySelector("[aria-live='polite']")?.textContent;
}

describe("what a key reads out at a stop", () => {
	it.each([
		[
			"a flow's first node: no share of a source it does not have",
			flow,
			["Home"],
			"Started cancel. Cancellations 4,000. Share of all 100%",
		],
		[
			"a flow's path: no share of all, which a path does not have",
			flow,
			["End"],
			"Started cancel to Left. Cancellations 2,700. Share of source 68%, Started cancel",
		],
		[
			"a stack's row with a part that has no value: the part said to have none",
			stack,
			["Home"],
			`Growth. Kept 655, 62% of those with a value. Paused ${ENGLISH.unvalued}. Left 402, 38% of those with a value`,
		],
	])("%s", (_case, scene, keys, read) => {
		expect(said(scene, keys)).toBe(read);
	});

	it("says a value a row lacks in the host's own word for no value", () => {
		expect(said(stack, ["Home"], { ...ENGLISH, unvalued: "kein Wert" })).toContain(
			"Paused kein Wert.",
		);
	});
});

describe("the reader's table of a flow and of a stack", () => {
	it("leaves blank, never missing, a column that does not apply to a row", () => {
		const table = readTable(flow);
		expect(table.columns.map((column) => column.label)).toEqual([
			"Cancellations",
			"Share of all",
			"Share of source",
		]);
		expect(table.row(0)?.cells).toEqual(["4,000", "100%", ""]);
		expect(table.row(table.size - 1)?.cells).toEqual(["2,700", "", "68% (Started cancel)"]);
	});

	it("heads a stack's columns with its parts in the legend's order, one a row lacks in its place", () => {
		const table = readTable(stack);
		expect(table.columns.map((column) => column.label)).toEqual(["Kept", "Paused", "Left"]);
		expect(table.row(0)?.cells).toEqual([
			"655 (62% of those with a value)",
			undefined,
			"402 (38% of those with a value)",
		]);
	});
});
