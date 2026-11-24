import { describe, expect, it } from "vitest";
import {
	ChartInputError,
	ENGLISH,
	measure,
	type Scene,
	type TreemapRow,
	treemapChart,
} from "../src/index";
import { env, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a treemap that a law over all data cannot say: the exact words of
// its summary, what a pointer finds on a cell and on Other, the tiers of a cell's words, the
// line that names what has no area, the words in another language, and the input it refuses.

const answers = measure("Answers", { whole: true });

/** Five parts, a zero, one below zero, one with no value, and a long tail too small to find. */
const MIXED: TreemapRow[] = [
	{ label: "Too expensive", value: 1240 },
	{ label: "Missing a feature", value: 860 },
	{ label: "Switched tools", value: 610 },
	{ label: "No longer needed", value: 470 },
	{ label: "Hard to set up", value: 330 },
	...Array.from({ length: 12 }, (_v, i) => ({ label: `Tail ${String(i + 1)}`, value: 1 })),
	{ label: "Refunded", value: -40 },
	{ label: "Unsure", value: 0 },
	{ label: "Not asked", value: null },
];

/** The cell Other is drawn as, found by its colour. */
const otherStop = (scene: Scene) =>
	stopsOf(scene).find((stop) => stop.items[0]?.color === "--dd-other");

describe("a treemap's words", () => {
	const scene = treemapChart(MIXED, { measure: answers }, env);

	// Other of the twelve tails alone would be a sliver too thin to find, so it holds the next
	// smallest part too.
	it("says how many parts, the largest, how few make half, what Other holds, and what has no area", () => {
		expect(scene.summary).toBe(
			"Treemap of Answers, 20 parts, 4 shown. Largest: Too expensive, 1,240, 35%. Largest 2 together: 60%. Other: 13 parts, 342, 9.7%: Hard to set up, Tail 1, Tail 2, Tail 3 and 9 more. Below zero, not drawn: Refunded −40. At zero, no area: Unsure. No value: 1 part.",
		);
	});

	it("names every row with no area in one line under the plot, and every row with no cell of its own in the scene", () => {
		expect(texts(scene, "more")).toEqual(["Not drawn: Refunded, Unsure, Not asked"]);
		expect(scene.left?.map((one) => one.label)).toEqual([
			"Hard to set up",
			...Array.from({ length: 12 }, (_v, i) => `Tail ${String(i + 1)}`),
			"Refunded",
			"Unsure",
			"Not asked",
		]);
	});

	it("tells a pointer a cell's value and share, and Other's parts, the first eight by name, the rest counted with their sum", () => {
		expect(stopsOf(scene)[0]).toMatchObject({
			key: "Too expensive",
			title: "Too expensive",
			items: [
				{ key: "value", label: "Answers", value: "1,240" },
				{ key: "share", label: "Share of total", value: "35%" },
			],
		});
		expect(otherStop(scene)?.items.map((item) => `${item.label} ${item.value}`)).toEqual([
			"Answers 342",
			"Share of total 9.7%",
			"Hard to set up 330",
			...Array.from({ length: 7 }, (_v, i) => `Tail ${String(i + 1)} 1`),
			"and 5 more 5",
		]);
	});
});

describe("a treemap's cells", () => {
	it.each([
		{
			label: "Missing a feature we need",
			size: [640, 320],
			name: ["Missing a feature we need"],
			value: ["860"],
			share: ["100%"],
		},
		{
			label: "Missing a feature we need",
			size: [160, 120],
			name: ["Missing a feature we", "need"],
			value: ["860"],
			share: ["100%"],
		},
		{ label: "Billing", size: [70, 60], name: ["Billing"], value: ["860"], share: [] },
		{
			label: "Missing a feature we need",
			size: [110, 60],
			name: ["Missing a", "feature we", "need"],
			value: [],
			share: [],
		},
		{ label: "Missing a feature we need", size: [60, 30], name: ["Missi…"], value: [], share: [] },
		{ label: "Missing a feature we need", size: [30, 30], name: [], value: [], share: [] },
	])(
		"writes in a cell of $size as much of its words as fit",
		({ label, size, name, value, share }) => {
			const [width = 0, height = 0] = size;
			const one = treemapChart([{ label, value: 860 }], { measure: answers }, sized(width, height));
			expect(texts(one, "name")).toEqual(name);
			expect(texts(one, "value")).toEqual(value);
			expect(texts(one, "share")).toEqual(share);
		},
	);

	it("writes a value given as decimal text with every digit", () => {
		const money = measure("MRR", { currency: "USD" });
		const exact = treemapChart(
			[{ label: "Enterprise", value: "1234567.89" }],
			{ measure: money },
			env,
		);
		expect(texts(exact, "value")).toEqual(["$1,234,567.89"]);
	});

	it("draws the words a host gives in its own language", () => {
		const words = {
			...ENGLISH,
			notDrawn: (named: readonly string[]) => `Nicht gezeichnet: ${named.join(", ")}`,
		};
		const german = treemapChart(MIXED, { measure: answers }, { ...env, words });
		expect(texts(german, "more")).toEqual(["Nicht gezeichnet: Refunded, Unsure, Not asked"]);
	});
});

describe("a treemap with nothing to draw", () => {
	it.each([
		{ rows: [], said: "Treemap of Answers, 0 parts." },
		{ rows: [{ label: "A", value: 0 }], said: "Treemap of Answers, 1 part. At zero, no area: A." },
		{
			rows: [{ label: "A", value: -3 }],
			said: "Treemap of Answers, 1 part. Below zero, not drawn: A −3.",
		},
		{ rows: [{ label: "A", value: null }], said: "Treemap of Answers, 1 part. No value: 1 part." },
	])("is its header and its words for $said", ({ rows, said }) => {
		const bare = treemapChart(rows, { title: "Why they left", measure: answers }, env);
		expect(bare.nodes.map((node) => node.part)).toEqual(["header"]);
		expect(bare.summary).toBe(said);
	});
});

describe("a treemap's input", () => {
	it.each([
		{
			field: "options.slots",
			call: () => treemapChart([], { measure: answers, slots: 1 } as never, env),
		},
		{ field: "measure", call: () => treemapChart([], {} as never, env) },
		{
			field: "rows[1].value",
			call: () =>
				treemapChart(
					[
						{ label: "A", value: 1 },
						{ label: "B", value: "lots" },
					],
					{ measure: answers },
					env,
				),
		},
		{
			field: "rows[0].text",
			call: () =>
				treemapChart([{ label: "A", value: 1, text: 5 } as never], { measure: answers }, env),
		},
	])("refuses $field by name", ({ field, call }) => {
		expect(call).toThrow(ChartInputError);
		expect(call).toThrow(expect.objectContaining({ field }));
	});
});
