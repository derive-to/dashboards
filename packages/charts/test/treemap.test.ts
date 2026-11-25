import { describe, expect, it } from "vitest";
import {
	ChartInputError,
	ENGLISH,
	measure,
	type Scene,
	type TreemapRow,
	treemapChart,
} from "../src/index";
import { apart, env, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a treemap that a law over all data cannot say: the exact words of
// its summary, what a pointer finds on a cell and on Other, the tiers of a cell's words, the
// line that names what has no area, the words in another language, and the input it refuses.

const answers = measure("Answers", { whole: true });
const mrr = measure("MRR", { currency: "USD" });

/** Five parts, a zero, one below zero, one with no value, and a long tail of parts of one size. */
const tailed = (each: number): TreemapRow[] => [
	{ label: "Too expensive", value: 1240 },
	{ label: "Missing a feature", value: 860 },
	{ label: "Switched tools", value: 610 },
	{ label: "No longer needed", value: 470 },
	{ label: "Hard to set up", value: 330 },
	...Array.from({ length: 12 }, (_v, i) => ({ label: `Tail ${String(i + 1)}`, value: each })),
	{ label: "Refunded", value: -40 },
	{ label: "Unsure", value: 0 },
	{ label: "Not asked", value: null },
];

/** A tail each too small to find, and together large enough: Other holds it. */
const MIXED = tailed(3);

/** A tail too small to find even together: it is left out, and no part with room is folded. */
const SLIVERS = tailed(1);

/** The cell Other is drawn as, found by its colour. */
const otherStop = (scene: Scene) =>
	stopsOf(scene).find((stop) => stop.items[0]?.color === "--dd-other");

describe("a treemap's words", () => {
	const scene = treemapChart(MIXED, { measure: answers }, env);

	it("says how many parts, the largest, how few make half, what Other holds, and what has no area", () => {
		expect(scene.summary).toBe(
			"Treemap of Answers, 20 parts, 5 shown. Largest: Too expensive, 1,240, 35%. Largest 2 together: 59%. Other: 12 parts, 36, 1.0%: Tail 1, Tail 10, Tail 11, Tail 12, and 8 more. Below zero, not in the shares: Refunded, −40. Zero: Unsure. No value, not in the shares: Not asked.",
		);
	});

	// Other of these twelve alone would be a sliver too thin to find. It does not take the next
	// smallest part to be found: that part keeps its cell, and the twelve are named as not drawn.
	it("leaves out parts too small to find even together, with their sum, and folds no part that has room", () => {
		const slivers = treemapChart(SLIVERS, { measure: answers }, env);
		expect(slivers.summary).toBe(
			"Treemap of Answers, 20 parts, 5 shown. Largest: Too expensive, 1,240, 35%. Largest 2 together: 60%. Too small to draw: 12 parts, 12, 0.34%: Tail 1, Tail 10, Tail 11, Tail 12, and 8 more. Below zero, not in the shares: Refunded, −40. Zero: Unsure. No value, not in the shares: Not asked.",
		);
		expect(otherStop(slivers)).toBeUndefined();
		expect(stopsOf(slivers).map((stop) => stop.title)).toContain("Hard to set up");
		expect(texts(slivers, "more")).toEqual([
			`No value, not in the shares: ${apart("Not asked")}. Below zero: ${apart("Refunded")}. Zero: ${apart("Unsure")}. Too small to draw: ${apart("Tail 1")}, 11 more`,
		]);
	});

	it("names every row with no area in one line under the plot, by why, and every row with no cell of its own in the scene", () => {
		expect(texts(scene, "more")).toEqual([
			`No value, not in the shares: ${apart("Not asked")}. Below zero: ${apart("Refunded")}. Zero: ${apart("Unsure")}`,
		]);
		expect(scene.left?.map((one) => one.label)).toEqual([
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
				{ key: "share", label: "Share of those above zero", value: "35%" },
			],
		});
		expect(otherStop(scene)?.items.map((item) => `${item.label} ${item.value}`)).toEqual([
			"Answers 36",
			"Share of those above zero 1.0%",
			// Tied parts go by key: "Tail 10" before "Tail 2".
			...[1, 10, 11, 12, 2, 3, 4, 5].map((i) => `Tail ${String(i)} 3`),
			"and 4 more 12",
		]);
	});

	// With no one largest to name, the summary names the parts themselves, as a parts chart does.
	it.each([
		["one part", [{ label: "Pro", value: 500 }], "Treemap of MRR, 1 part. Parts: Pro, $500, 100%."],
		[
			"two largest that read alike",
			[
				{ label: "Pro", value: 500 },
				{ label: "Team", value: 500 },
				{ label: "Basic", value: 100 },
			],
			"Treemap of MRR, 3 parts. Parts: Pro, $500, 45%; Team, $500, 45%; Basic, $100, 9.1%.",
		],
		[
			"six that read alike, the first few named and the rest counted",
			["A", "B", "C", "D", "E", "F"].map((label) => ({ label, value: 100 })),
			"Treemap of MRR, 6 parts. Parts: A, $100, 17%; B, $100, 17%; C, $100, 17%; D, $100, 17%; and 2 more. Largest 3 together: 50%.",
		],
	])("names the parts when no one is largest: %s", (_name, rows, said) => {
		expect(treemapChart(rows, { measure: mrr }, env).summary).toBe(said);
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
			notInShares: (named: readonly string[]) => `Ohne Wert: ${named.join(", ")}`,
			belowZeros: (named: readonly string[]) => `Unter null: ${named.join(", ")}`,
			zeros: (named: readonly string[]) => `Null: ${named.join(", ")}`,
			shareOfAbove: "Anteil an denen über null",
		};
		const german = treemapChart(MIXED, { measure: answers }, { ...env, words });
		expect(texts(german, "more")).toEqual([
			`Ohne Wert: ${apart("Not asked")}. Unter null: ${apart("Refunded")}. Null: ${apart("Unsure")}`,
		]);
		expect(stopsOf(german)[0]?.items[1]?.label).toBe("Anteil an denen über null");
	});
});

describe("a treemap with nothing to draw", () => {
	it("says on screen that it was given no rows", () => {
		const bare = treemapChart([], { title: "Why they left", measure: answers }, env);
		expect(bare.nodes.map((node) => node.part)).toEqual(["header", "more"]);
		expect(texts(bare, "more")).toEqual(["No rows"]);
		expect(bare.summary).toBe("Treemap of Answers, 0 parts.");
	});

	it.each([
		{
			rows: [{ label: "A", value: 0 }],
			value: ["0"],
			why: [],
			said: "Treemap of Answers, 1 part. Zero: A.",
		},
		{
			rows: [{ label: "A", value: -3 }],
			value: ["−3"],
			why: ["below zero, not drawn"],
			said: "Treemap of Answers, 1 part. Below zero: A, −3.",
		},
		{
			rows: [{ label: "A", value: null }],
			value: [],
			why: ["no value"],
			said: "Treemap of Answers, 1 part. No value: A.",
		},
	])(
		"with no part above zero names each row and why, as a parts chart does: $said",
		({ rows, value, why, said }) => {
			const named = treemapChart(rows, { title: "Why they left", measure: answers }, env);
			expect(of(named, "cell", "rect")).toEqual([]);
			expect(texts(named, "name")).toEqual(["A"]);
			expect(texts(named, "value")).toEqual(value);
			expect(texts(named, "share")).toEqual(why);
			expect(stopsOf(named)).toEqual([]);
			expect(named.summary).toBe(said);
		},
	);

	it("draws no cell and writes no share of a measure whose values do not add up, and says why on screen", () => {
		const churn = measure("Churn", { percent: true });
		const rate = treemapChart(
			[
				{ label: "Monthly", value: 0.061 },
				{ label: "Annual", value: 0.024 },
			],
			{ title: "Churn by billing", measure: churn },
			env,
		);
		expect(of(rate, "cell", "rect")).toEqual([]);
		expect(stopsOf(rate)).toEqual([]);
		expect(texts(rate, "share")).toEqual([]);
		expect(texts(rate, "more")).toEqual(["These values do not add up to a whole"]);
		expect(rate.summary).toBe(
			"Treemap of Churn, 2 parts. Its values do not add up to a whole, so no part is drawn.",
		);
	});
});

describe("a treemap's Other", () => {
	/** A query with a limit: its rest comes back as one row named Other. */
	const limited: TreemapRow[] = [
		{ label: "Too expensive", value: 1240 },
		{ label: "Other", value: 700 },
		{ label: "Missing a feature", value: 860 },
		{ label: "Switched tools", value: 610 },
	];

	it("draws a host's Other as the one grey Other cell, laid last, under its own name", () => {
		const scene = treemapChart(limited, { measure: answers }, env);
		const cells = of(scene, "cell", "rect");
		expect(cells.map((cell) => cell.key)).toEqual([
			"Too expensive",
			"Missing a feature",
			"Switched tools",
			"Other",
		]);
		expect(cells.filter((cell) => cell.fill === "--dd-other").map((cell) => cell.key)).toEqual([
			"Other",
		]);
		expect(otherStop(scene)?.title).toBe("Other");
		expect(scene.left).toBeUndefined();
	});

	it("folds the parts too small to find into the host's Other, and says how many it took", () => {
		const scene = treemapChart([...limited, ...tailed(3).slice(5, 17)], { measure: answers }, env);
		const other = otherStop(scene);
		expect(stopsOf(scene).filter((stop) => stop.items[0]?.color === "--dd-other")).toHaveLength(1);
		expect(other?.title).toBe(`${apart("Other")} +12`);
		expect(other?.key).toBe("Other");
		expect(other?.items.slice(0, 2).map((item) => item.value)).toEqual(["736", "21%"]);
	});

	it("takes a row flagged as Other, and keeps apart a row named Other that says it is not", () => {
		const flagged = treemapChart(
			[
				...limited.filter((row) => row.label !== "Other"),
				{ label: "Rest", value: 700, other: true },
			],
			{ measure: answers },
			env,
		);
		const unflagged = treemapChart(
			[
				...limited.filter((row) => row.label !== "Other"),
				{ label: "Other", value: 700, other: false },
			],
			{ measure: answers },
			env,
		);
		expect(otherStop(flagged)?.title).toBe("Rest");
		expect(otherStop(unflagged)).toBeUndefined();
	});
});

describe("a treemap's reader table", () => {
	it("carries every row with no cell of its own after the cells, with its value and why", () => {
		const scene = treemapChart(MIXED, { measure: answers }, env);
		expect(scene.hover?.unseen).toEqual([
			{
				key: "Refunded",
				title: "Refunded",
				items: [
					{ key: "value", value: "−40" },
					{ key: "share", value: "below zero, not drawn" },
				],
			},
			{
				key: "Unsure",
				title: "Unsure",
				items: [
					{ key: "value", value: "0" },
					{ key: "share", value: "0%" },
				],
			},
			{
				key: "Not asked",
				title: "Not asked",
				items: [{ key: "share", value: "no value, not in the shares" }],
			},
		]);
	});

	it("carries the parts too small to draw after those with no area, largest first and ties by key, with their values and why", () => {
		const scene = treemapChart(SLIVERS, { measure: answers }, env);
		// Refunded, Unsure and Not asked come first, in the order given.
		expect(scene.hover?.unseen?.slice(3, 5)).toEqual([
			{
				key: "Tail 1",
				title: "Tail 1",
				items: [
					{ key: "value", value: "1" },
					{ key: "share", value: "too small to draw" },
				],
			},
			{
				key: "Tail 10",
				title: "Tail 10",
				items: [
					{ key: "value", value: "1" },
					{ key: "share", value: "too small to draw" },
				],
			},
		]);
	});
});

describe("a treemap's input", () => {
	it.each([
		...[1.5, -1, 6, "1"].map((slot) => ({
			field: "slot",
			call: () => treemapChart([], { measure: answers, slot } as never, env),
		})),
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
		{
			field: "rows[2].key",
			call: () =>
				treemapChart(
					[
						{ label: "A", value: 1 },
						{ label: "B", value: 2 },
						{ label: "A", value: 3 },
					],
					{ measure: answers },
					env,
				),
		},
	])("refuses $field by name", ({ field, call }) => {
		expect(call).toThrow(ChartInputError);
		expect(call).toThrow(expect.objectContaining({ field }));
	});
});
