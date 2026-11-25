import { describe, expect, it } from "vitest";
import {
	ChartInputError,
	ENGLISH,
	measure,
	type Scene,
	type StackData,
	type StackOptions,
	stackChart,
	stackOf,
} from "../src/index";
import { cleaned } from "../src/kinds/stack-data";
import { splitOf } from "../src/kinds/stack-split";
import { apart, env, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a stack that a law over all data cannot say: the words of its
// summary in each way of standing, what a pointer is shown on a row, how Other is named and what
// it holds, the totals and when they are not written, the line naming values with no mark, a
// measure that does not add up, the room it gives way in, a host's own words, and the input it
// refuses.

const sessions = measure("Sessions", { whole: true });
const churn = measure("Churn", { percent: true, additive: false });

/** Cancel sessions by plan and outcome. */
const OUTCOMES: StackData = {
	rows: [{ label: "Starter" }, { label: "Growth" }, { label: "Scale" }],
	parts: [{ label: "Kept" }, { label: "Paused" }, { label: "Left" }],
	values: [
		[412, 138, 590],
		[655, 160, 402],
		[388, 71, 156],
	],
};

/** Eight products: past the palette's six, the two smallest over all rows fold into Other. */
const PRODUCTS: StackData = {
	rows: [{ label: "North" }, { label: "South" }],
	parts: ["Core", "Analytics", "Seats", "Storage", "Support", "Training", "Events", "Books"].map(
		(label) => ({ label }),
	),
	values: [
		[400, 180, 90, 40, 20, 12, 3, 2],
		[300, 140, 80, 30, 18, 10, 2, 1],
	],
};

const chart = (data: StackData, options: Partial<StackOptions> = {}, at = env): Scene =>
	stackChart(data, { measure: sessions, ...options }, at);

/** The words a scene writes past its bars' ends. */
const totals = (scene: Scene) => texts(scene, "value");

describe("a stack", () => {
	it.each([
		{
			arrange: "stacked" as const,
			summary:
				"Stacked bars of Sessions, 3 rows by 3 parts. Largest row: Growth, 1,217. " +
				"Largest part: Kept, 49% of all. Parts: Kept, 49%; Paused, 12%; Left, 39%.",
		},
		{
			arrange: "share" as const,
			summary:
				"Stacked bars of Sessions as shares of each row, 3 rows by 3 parts. Largest row: Growth, 1,217. " +
				"Largest part: Kept, 49% of all. Parts: Kept, 49%; Paused, 12%; Left, 39%.",
		},
		{
			arrange: "grouped" as const,
			summary:
				"Grouped bars of Sessions, 3 rows by 3 parts. Largest row: Growth, 1,217. " +
				"Largest part: Kept, 49% of all. Parts: Kept, 49%; Paused, 12%; Left, 39%.",
		},
	])(
		"says what it is when $arrange, its largest row and part, and every part's share",
		({ arrange, summary }) => {
			expect(chart(OUTCOMES, { arrange }).summary).toBe(summary);
		},
	);

	it("shows a pointer each part's value and share of the row, and the row's total beside its name", () => {
		expect(stopsOf(chart(OUTCOMES))[0]).toMatchObject({
			key: "Starter",
			title: "Starter",
			note: "Total 1,140",
			items: [
				{ key: "Kept", label: "Kept", value: "412", aside: "36%" },
				{ key: "Paused", label: "Paused", value: "138", aside: "12%" },
				{ key: "Left", label: "Left", value: "590", aside: "52%" },
			],
		});
	});

	it("writes each row's total past its bar, and none on the segments", () => {
		expect(totals(chart(OUTCOMES))).toEqual(["1,140", "1,217", "615"]);
		expect(totals(chart(OUTCOMES, { arrange: "share" }))).toEqual([]);
	});

	it("folds the smallest parts past the palette into Other, which says how many it holds", () => {
		const scene = chart(PRODUCTS, {}, sized(800, 260));
		expect(texts(scene, "legend")).toEqual([
			"Core",
			"Analytics",
			"Seats",
			"Storage",
			"Support",
			"Training",
			"Other (2)",
		]);
		expect(scene.left?.map((left) => left.label)).toEqual(["Events", "Books"]);
		expect(scene.summary).toContain("Other holds 2 parts: Events, Books.");
		expect(stopsOf(scene)[0]?.items.at(-1)).toMatchObject({ label: "Other (2)", value: "5" });
	});

	it("names a value missing or below zero under the rows by why, draws no segment for it, and writes no total for its row", () => {
		const data = {
			...OUTCOMES,
			values: [
				[412, 138, 590],
				[655, null, 402],
				[388, 71, -6],
			],
		};
		const scene = chart(data, {}, sized(640, 260));
		expect(totals(scene)).toEqual(["1,140"]);
		expect(texts(scene, "more")).toEqual([
			`No value: ${apart("Growth · Paused")}. Below zero: ${apart("Scale · Left")}`,
		]);
		expect(scene.summary).toContain(
			"Below zero, not in the shares: Scale · Left, −6. No value, not in the shares: Growth · Paused.",
		);
		expect(stopsOf(scene)[2]?.items.at(-1)).toMatchObject({
			value: "−6",
			aside: "below zero, not drawn",
		});
		expect(stopsOf(scene)[1]?.items.map((item) => item.aside)).toEqual([
			"62% of those with a value",
			"38% of those with a value",
		]);
		expect(stopsOf(scene)[2]?.items.map((item) => item.aside)).toEqual([
			"85% of those above zero",
			"15% of those above zero",
			"below zero, not drawn",
		]);
	});

	it.each([
		["stacked", {}],
		["side by side", { arrange: "grouped" as const }],
		["as shares", { arrange: "share" as const }],
	])(
		"%s, names a value of zero under the rows and in the summary, as it draws no segment, and keeps its row's total and shares",
		(_case, options) => {
			const data = {
				...OUTCOMES,
				values: [
					[412, 0, 590],
					[655, 120, 402],
					[388, 71, 6],
				],
			};
			const scene = chart(data, options, sized(640, 260));
			expect(texts(scene, "more")).toEqual([`Zero: ${apart("Starter · Paused")}`]);
			expect(scene.summary).toContain("Zero: Starter · Paused.");
			expect(stopsOf(scene)[0]?.items.map((item) => item.aside)).toEqual(["41%", "0%", "59%"]);
		},
	);

	it("as shares, says under the rows that a value missing is not in its row's shares, and so does a pointer", () => {
		const data = {
			rows: [{ label: "Starter" }, { label: "Growth" }],
			parts: [{ label: "Kept" }, { label: "Paused" }],
			values: [
				[5, null],
				[3, 4],
			],
		};
		const scene = chart(data, { arrange: "share" }, sized(640, 220));
		expect(texts(scene, "more")).toEqual([
			`No value, not in the shares: ${apart("Starter · Paused")}`,
		]);
		expect(stopsOf(scene).map((stop) => stop.items.map((item) => item.aside))).toEqual([
			["100% of those with a value"],
			["43%", "57%"],
		]);
		expect(stopsOf(scene)[0]?.note).toBeUndefined();
	});

	it.each([
		{
			name: "no rows",
			data: { rows: [], parts: [{ label: "Kept" }], values: [] },
			says: "No rows",
		},
		{
			name: "every value missing",
			data: { rows: [{ label: "Starter" }], parts: [{ label: "Kept" }], values: [[null]] },
			says: "Every value is missing",
		},
		{
			name: "no value above zero",
			data: {
				rows: [{ label: "Starter" }],
				parts: [{ label: "Kept" }, { label: "Left" }],
				values: [[0, -4]],
			},
			says: "No value above zero",
		},
	])("with $name says why on screen, and draws nothing else", ({ data, says }) => {
		const scene = chart(data, { title: "Sessions" });
		expect(scene.nodes.map((node) => node.part)).toEqual(["header", "more"]);
		expect(texts(scene, "more")).toEqual([says]);
	});

	it("stands a measure that does not add up side by side, whatever is asked, and says why", () => {
		const scene = chart(
			{
				...OUTCOMES,
				values: [
					[0.06, 0.02, 0.01],
					[0.04, 0.01, 0.02],
					[0.03, 0.01, 0.0],
				],
			},
			{ measure: churn, arrange: "stacked" },
		);
		expect(scene.summary).toBe(
			"Grouped bars of Churn, 3 rows by 3 parts. Its values do not add up, so the parts stand side by side. " +
				"Highest: Starter · Kept, 6.0%. Zero: Scale · Left.",
		);
		expect(totals(scene)).toEqual([]);
		expect(texts(scene, "more")).toEqual([`Zero: ${apart("Scale · Left")}`]);
	});

	it("leaves out the parts past the palette of a measure that does not add up, and names them on screen and in its table", () => {
		const scene = chart(PRODUCTS, { measure: churn }, sized(800, 300));
		expect(texts(scene, "legend")).toHaveLength(6);
		expect(scene.left?.map((left) => left.label)).toEqual(["Events", "Books"]);
		expect(scene.summary).toContain("Not shown: Events, Books.");
		expect(texts(scene, "more")).toEqual(["Not shown: \u2068Events\u2069, \u2068Books\u2069"]);
		expect(scene.hover?.columns?.slice(-2).map((column) => column.label)).toEqual([
			"Events",
			"Books",
		]);
		expect(
			scene.hover?.stops[0]?.items.slice(-2).map((item) => [item.label, item.aside, item.bounds]),
		).toEqual([
			["Events", "not shown", undefined],
			["Books", "not shown", undefined],
		]);
	});

	it("draws the first rows that fit and names the rest on a line under them", () => {
		const rows = Array.from({ length: 12 }, (_v, i) => ({ label: `Plan ${String(i + 1)}` }));
		const scene = chart(
			{ ...OUTCOMES, rows, values: rows.map(() => [3, 2, 1]) },
			{},
			sized(320, 220),
		);
		expect(stopsOf(scene).length).toBeLessThan(12);
		expect(texts(scene, "more")[0]).toMatch(/^Not shown: \u2068Plan \d+\u2069, /u);
		expect(scene.summary).toMatch(
			/^Stacked bars of Sessions, 12 rows by 3 parts, \d+ rows shown\./u,
		);
	});

	it("is its header and its words where there is no room to name its parts' colours", () => {
		const scene = chart(
			PRODUCTS,
			{ title: "Revenue", subtitle: "By region and product" },
			sized(120, 80),
		);
		expect(of(scene, "bar", "rect")).toEqual([]);
		expect(scene.summary).toMatch(/^Stacked bars of Sessions, 2 rows by 8 parts\./u);
	});

	it("asked only how tall it would be, answers with its header and the height of its rows", () => {
		const scene = chart(OUTCOMES, {}, { ...sized(640, 100), sizing: true });
		expect(scene.nodes).toEqual([]);
		expect(scene.natural).toBeGreaterThan(3 * 20);
	});

	it("draws the host's own words and keeps every digit of a value given as decimal text", () => {
		const words = { ...ENGLISH, holds: (count: number) => `Autre ×${String(count)}` };
		const scene = chart(PRODUCTS, {}, { ...sized(800, 260), words });
		expect(texts(scene, "legend").at(-1)).toBe("Autre ×2");
		const exact = chart(
			{ ...OUTCOMES, values: [["412.25", 1, 1]], rows: [{ label: "Starter" }] },
			{ measure: measure("Revenue", { currency: "USD" }) },
		);
		expect(stopsOf(exact)[0]?.items[0]?.value).toBe("$412.25");
	});

	// A list that long does not fit on the stack as the arguments of one call.
	it("ranks a row of a measure that does not add up by its largest value, however many values it has", () => {
		const parts = Array.from({ length: 150_000 }, (_v, i) => ({
			key: `p${String(i)}`,
			label: "Other",
			other: true,
		}));
		const grid = cleaned(
			{ rows: [{ label: "Pro" }], parts, values: [parts.map((_p, i) => i % 7)] },
			churn,
		);
		const split = splitOf(grid, { measure: churn, words: ENGLISH, sort: "value", stacks: false });
		expect(split.bars[0]?.rank).toBe(6);
	});

	it("adds up a row's values given as decimal text exactly, so its total says what its parts say", () => {
		const exact = chart(
			{
				rows: [{ label: "Enterprise" }, { label: "Team" }],
				parts: [{ label: "Seats" }, { label: "Add-ons" }],
				values: [
					["12345678901234567.89", "0.01"],
					["10.25", "0.50"],
				],
			},
			{ measure: measure("Revenue", { currency: "USD" }) },
		);
		expect(stopsOf(exact)[0]?.note).toBe("Total $12,345,678,901,234,567.90");
		expect(exact.summary).toContain("Largest row: Enterprise, $12,345,678,901,234,567.90.");
	});

	it.each([
		{ field: "stack", data: [] },
		{ field: "parts", data: { rows: [], parts: {}, values: [] } },
		{ field: "parts[0].label", data: { rows: [], parts: [{}], values: [] } },
		...[1.5, -1, 6, "1"].map((slot) => ({
			field: "parts[0].slot: Expected a whole number from 0 to 5",
			data: { rows: [], parts: [{ label: "A", slot }], values: [] },
		})),
		{
			field: "parts[1].key",
			data: { rows: [], parts: [{ label: "A" }, { label: "A" }], values: [] },
		},
		{
			field: "rows[1].key",
			data: { rows: [{ label: "A" }, { label: "A" }], parts: [], values: [[], []] },
		},
		{ field: "rows[0].label", data: { rows: [{}], parts: [], values: [[]] } },
		{ field: "values[0]", data: { rows: [{ label: "A" }], parts: [], values: [[1]] } },
		{ field: "values", data: { rows: [{ label: "A" }], parts: [], values: [] } },
		{
			field: "values[0][0]",
			data: { rows: [{ label: "A" }], parts: [{ label: "B" }], values: [["lots"]] },
		},
	])("refuses $field", ({ field, data }) => {
		// A JavaScript caller can send what the types do not allow: the chart names the field.
		const call = () => stackChart(data as never, { measure: sessions }, env);
		expect(call).toThrow(ChartInputError);
		expect(call).toThrow(field);
	});

	it.each([
		{ field: "options.colour", options: { measure: sessions, colour: "red" } },
		{ field: "sort", options: { measure: sessions, sort: "change" } },
		{ field: "arrange", options: { measure: sessions, arrange: "spread" } },
	])("refuses the option $field", ({ field, options }) => {
		const call = () => stackChart(OUTCOMES, options as never, env);
		expect(call).toThrow(ChartInputError);
		expect(call).toThrow(field);
	});
});

describe("a stack made from long rows", () => {
	/** Cancel sessions as a query of plan, outcome and count returns them, Growth with no Paused row. */
	const rows = [
		{ row: "Starter", part: "Kept", value: 412 },
		{ row: "Starter", part: "Paused", value: 138 },
		{ row: "Starter", part: "Left", value: 590 },
		{ row: "Growth", part: "Kept", value: "655", text: "655 sessions" },
		{ row: "Growth", part: "Left", value: 402 },
	];

	it("takes its rows and parts in the order they first come, a pair no row gives missing", () => {
		expect(stackOf(rows)).toEqual({
			rows: [{ label: "Starter" }, { label: "Growth" }],
			parts: [{ label: "Kept" }, { label: "Paused" }, { label: "Left" }],
			values: [
				[412, 138, 590],
				["655", null, 402],
			],
			texts: [
				[undefined, undefined, undefined],
				["655 sessions", undefined, undefined],
			],
		});
	});

	it("draws the stack its matrix draws", () => {
		const matrix = {
			rows: [{ label: "Starter" }, { label: "Growth" }],
			parts: [{ label: "Kept" }, { label: "Paused" }, { label: "Left" }],
			values: [
				[412, 138, 590],
				["655", null, 402],
			],
		};
		const long = stackOf(rows.map(({ row, part, value }) => ({ row, part, value })));
		expect(stackChart(long, { measure: sessions }, env)).toEqual(
			stackChart(matrix, { measure: sessions }, env),
		);
	});

	it.each([
		{ field: "rows", given: { row: "A" } },
		{ field: "rows[0].part", given: [{ row: "A", value: 1 }] },
		{ field: "rows[0].row", given: [{ row: 3, part: "A", value: 1 }] },
		{ field: "rows[0].text", given: [{ row: "A", part: "B", value: 1, text: 4 }] },
		{
			field: "rows[1].value",
			given: [
				{ row: "A", part: "B", value: 1 },
				{ row: "A", part: "C", value: "lots" },
			],
		},
		{
			field: "rows[1]",
			given: [
				{ row: "A", part: "B", value: 1 },
				{ row: "A", part: "B", value: 2 },
			],
		},
	])("refuses $field", ({ field, given }) => {
		// A JavaScript caller can send what the types do not allow: the helper names the field.
		const call = () => stackOf(given as never);
		expect(call).toThrow(ChartInputError);
		expect(call).toThrow(`${field}: `);
	});
});
