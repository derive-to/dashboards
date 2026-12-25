import {
	ENGLISH,
	flowChart,
	measure,
	partsChart,
	stackChart,
	swarmChart,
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

const parts = partsChart(
	[
		{ label: "Too expensive", value: 1240 },
		{ label: "Missing features", value: 590 },
		{ label: "Switched tools", value: 410 },
	],
	{ measure: measure("Sessions") },
	env,
);

/** Three accounts in two plans, as a host would send them. */
const ACCOUNTS = [
	{ key: "a", label: "Amber Labs", value: 12, size: 2586, group: "Pro" },
	{ key: "b", label: "Birch Works", value: 29, size: 2852, group: "Pro" },
	{ key: "c", label: "Cobalt Freight", value: 64, size: 900, group: "Team" },
];

const swarm = swarmChart(
	ACCOUNTS.map(({ size: _size, ...point }) => point),
	{ measure: measure("Health score") },
	env,
);

const sizedSwarm = swarmChart(
	ACCOUNTS,
	{ measure: measure("Health score"), size: measure("MRR", { currency: "USD" }) },
	env,
);

/** What the live region says after these keys, on a chart drawn from this scene in these words. */
function said(scene: typeof flow, keys: readonly string[], words: Words = ENGLISH) {
	render(<Chart draw={() => scene} width={600} height={300} words={words} />);
	for (const key of keys) fireEvent.keyDown(screen.getByRole("group"), { key });
	return document.querySelector("[aria-live='polite']")?.textContent;
}

/** The value Enter selects after these keys, by its stop's key and its own. */
function selected(scene: typeof flow, keys: readonly string[]) {
	const picked: string[] = [];
	render(
		<Chart
			draw={() => scene}
			width={600}
			height={300}
			onSelect={(stop, item) => {
				picked.push(`${stop.key} ${item.key}`);
			}}
		/>,
	);
	for (const key of [...keys, "Enter"]) fireEvent.keyDown(screen.getByRole("group"), { key });
	return picked;
}

describe("what a key reads out", () => {
	it.each([
		[
			"at a flow's first node: no share of a source it does not have",
			flow,
			["Home"],
			"Started cancel. Cancellations 4,000. Share of all 100%",
		],
		[
			"at a flow's path: no share of all, which a path does not have",
			flow,
			["End"],
			"Started cancel to Left. Cancellations 2,700. Share of source 67.5%, Started cancel",
		],
		[
			"at a stack's row with a part that has no value: the part said to have none",
			stack,
			["Home"],
			`Growth. Kept 655, 61.97% of those with a value. Paused ${ENGLISH.unvalued}. Left 402, 38.03% of those with a value`,
		],
		[
			"within a stop, a part's share, with the part it is of",
			parts,
			["ArrowRight", "ArrowRight", "ArrowDown"],
			"Missing features, Share of total 26.34%",
		],
		[
			"within a stop, a dot's size, with the point it is of",
			sizedSwarm,
			["ArrowRight", "ArrowDown"],
			"Cobalt Freight, MRR $900",
		],
		[
			"within a stop, no step onto a point's group, which says what the point is and is no value of it",
			sizedSwarm,
			["ArrowRight", "ArrowDown", "ArrowDown"],
			"Cobalt Freight, MRR $900",
		],
		[
			"within a stop, a point's group with the point, when the key lights it",
			swarm,
			["ArrowRight", "ArrowDown"],
			"Cobalt Freight. Health score 64. Group Team",
		],
	])("%s", (_case, scene, keys, read) => {
		expect(said(scene, keys)).toBe(read);
	});

	it("selects a point's values and never its group", () => {
		expect(selected(sizedSwarm, ["ArrowRight", "ArrowDown", "ArrowDown"])).toEqual(["c size"]);
		cleanup();
		expect(selected(swarm, ["ArrowRight", "ArrowDown"])).toEqual(["c value"]);
	});

	it("says a value a row lacks in the host's own word for no value", () => {
		expect(said(stack, ["Home"], { ...ENGLISH, unvalued: "kein Wert" })).toContain(
			"Paused kein Wert.",
		);
	});
});

/** A flow whose start a link with no value leaves: every share of all of it is not known. */
const open = (words: Words) =>
	flowChart(
		{
			links: [
				{ from: "started", to: "kept", value: 1300 },
				{ from: "started", to: "left", value: null },
				{ from: "kept", to: "paused", value: 400 },
			],
		},
		{ measure: measure("Cancellations") },
		{ ...env, words },
	);

describe("the reader's table of a flow and of a stack", () => {
	it("says why a cell has no value where a row has none to give, never missing, and leaves blank a column that does not apply", () => {
		const table = readTable(flow);
		expect(table.columns.map((column) => column.label)).toEqual([
			"Cancellations",
			"Share of all",
			"Share of source",
		]);
		expect(table.row(0)?.cells).toEqual(["4,000", "100%", "no source"]);
		expect(table.row(table.size - 1)?.cells).toEqual(["2,700", "", "67.5% (Started cancel)"]);
	});

	it("says a share not known as not known, in the host's own words", () => {
		const table = readTable(open({ ...ENGLISH, notKnown: "unbekannt", noSource: "keine Quelle" }));
		expect(table.columns.map((column) => column.label)).toEqual([
			"Cancellations",
			"Share of all",
			"Share of source",
		]);
		expect(table.row(0)?.cells).toEqual(["at least 1,300", "unbekannt", "keine Quelle"]);
		expect(table.row(1)?.cells).toEqual(["1,300", "unbekannt", "unbekannt"]);
	});

	it("heads a stack's columns with its parts in the legend's order, one a row lacks in its place", () => {
		const table = readTable(stack);
		expect(table.columns.map((column) => column.label)).toEqual(["Kept", "Paused", "Left"]);
		expect(table.row(0)?.cells).toEqual([
			"655 (61.97% of those with a value)",
			undefined,
			"402 (38.03% of those with a value)",
		]);
	});
});
