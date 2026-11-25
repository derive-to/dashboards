import { describe, expect, it } from "vitest";
import { type ChartInputError, type FlowData, flowChart, measure, pairKey } from "../src/index";
import { env, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a flow that a law over all data cannot say: the summary's words,
// what a label and a tooltip say, which colour a node wears, how a stage with too many nodes
// folds, what is drawn when there is no room or nothing to draw, and each input refused.

const sessions = measure("Sessions", { whole: true });

const CANCELS: FlowData = {
	nodes: [
		{ key: "start", label: "Started cancel" },
		{ key: "kept", label: "Kept", tone: "good" },
		{ key: "left", label: "Left", tone: "bad" },
		{ key: "discount", label: "Discount" },
		{ key: "pause", label: "Pause" },
	],
	links: [
		{ from: "start", to: "kept", value: 1300 },
		{ from: "start", to: "left", value: 2700 },
		{ from: "kept", to: "discount", value: 700 },
		{ from: "kept", to: "pause", value: 600 },
	],
};

/** Fourteen sources into one end: more than a short stage has room for. */
const MANY: FlowData = {
	links: Array.from({ length: 14 }, (_v, i) => ({
		from: `Source ${String(i + 1)}`,
		to: "End",
		value: 1000 - i * 50,
	})),
};

/** Whether a scene is its header alone: no mark and no stop. */
const alone = (data: FlowData, width: number, height: number) => {
	const scene = flowChart(data, { measure: sessions }, sized(width, height));
	return {
		nodes: scene.nodes.map((node) => node.part),
		why: texts(scene, "more"),
		stops: stopsOf(scene).length,
		summary: scene.summary,
	};
};

/** Vitest types its asymmetric matcher as any; toThrow reads the error's name and field. */
const invalid = (field: string): Pick<ChartInputError, "field" | "name"> =>
	expect.objectContaining({ name: "ChartInputError", field }) as Pick<
		ChartInputError,
		"field" | "name"
	>;

describe("a flow", () => {
	const scene = flowChart(CANCELS, { measure: sessions }, env);

	it("says where the flow starts and ends, and its largest path", () => {
		expect(scene.summary).toBe(
			"Flow of Sessions, 3 stages, 5 nodes, 4 paths. Starts: Started cancel, 4,000. Ends: Left, 2,700, 68%; Discount, 700, 18%; Pause, 600, 15%. Largest path: Started cancel to Left, 2,700, 68% of all.",
		);
	});

	it("labels each node with its name, its value and its share of the first stage, the one start with no share", () => {
		expect(texts(scene, "name")).toEqual([
			"Started cancel 4,000",
			"Kept 1,300 · 33%",
			"Left 2,700 · 68%",
			"Discount 700 · 18%",
			"Pause 600 · 15%",
		]);
	});

	it("tells a pointer a node's value, its share of all and of the node it came from", () => {
		expect(stopsOf(scene).find((stop) => stop.key === "discount")).toMatchObject({
			title: "Discount",
			items: [
				{ key: "value", label: "Sessions", value: "700" },
				{ key: "share", label: "Share of all", value: "18%" },
				{ key: "source", label: "Share of source", value: "54%", aside: "Kept" },
			],
		});
	});

	it("tells a pointer no share of source for a node fed by a stage and by one it skipped, as what reached the later one is inside the earlier", () => {
		// 1,000 open the cancel page; 600 see an offer; of those 250 keep and 350 cancel; 400
		// cancel from the page itself. Kept came from the offer alone: 250 of 600 is 42%. The 750
		// who cancelled came from the page and from the offer, and the offer's 600 are inside the
		// page's 1,000: no sum of the two is a whole, so only the share of all is said, 75%.
		const skipped = flowChart(
			{
				links: [
					{ from: "Cancel page", to: "Saw offer", value: 600 },
					{ from: "Saw offer", to: "Kept", value: 250 },
					{ from: "Saw offer", to: "Cancelled", value: 350 },
					{ from: "Cancel page", to: "Cancelled", value: 400 },
				],
			},
			{ measure: sessions },
			env,
		);
		const items = (key: string) => stopsOf(skipped).find((stop) => stop.key === key)?.items;
		expect(items("Kept")).toMatchObject([
			{ key: "value", value: "250" },
			{ key: "share", value: "25%" },
			{ key: "source", label: "Share of source", value: "42%", aside: "Saw offer" },
		]);
		expect(items("Cancelled")).toMatchObject([
			{ key: "value", value: "750" },
			{ key: "share", label: "Share of all", value: "75%" },
		]);
		expect(items("Cancelled")).toHaveLength(2);
	});

	it("tells a pointer a node's share of all its sources together, named, when none of them feeds another", () => {
		// 500 come from search and 300 from ads; 50 and 30 sign up: 80 of 800 is 10%.
		const merged = flowChart(
			{
				links: [
					{ from: "Search", to: "Signed up", value: 50 },
					{ from: "Search", to: "Left", value: 450 },
					{ from: "Ads", to: "Signed up", value: 30 },
					{ from: "Ads", to: "Left", value: 270 },
				],
			},
			{ measure: sessions },
			env,
		);
		expect(stopsOf(merged).find((stop) => stop.key === "Signed up")?.items).toMatchObject([
			{ key: "value", value: "80" },
			{ key: "share", value: "10%" },
			{ key: "source", label: "Share of source", value: "10%", aside: "Search, Ads" },
		]);
	});

	it("writes a value given as decimal text with every digit, and adds such values exactly", () => {
		const exact = flowChart(
			{
				links: [
					{ from: "a", to: "b", value: "9007199254740993.25" },
					{ from: "a", to: "b", value: "1" },
					{ from: "a", to: "c", value: "0.5" },
				],
			},
			{ measure: measure("Revenue") },
			env,
		);
		const valueAt = (key: string) =>
			stopsOf(exact)
				.find((stop) => stop.key === key)
				?.items.find((item) => item.key === "value")?.value;
		expect(valueAt(pairKey("a", "b"))).toBe("9,007,199,254,740,994.25");
		expect(valueAt("a")).toBe("9,007,199,254,740,994.75");
		expect(texts(exact, "name")[0]).toBe("a 9,007,199,254,740,994.75");
		expect(exact.summary).toContain("Starts: a, 9,007,199,254,740,994.75.");
		expect(exact.summary).toContain("Largest path: a to b, 9,007,199,254,740,994.25");
	});

	it("tells a pointer a path's value and its share of the node it left", () => {
		expect(stopsOf(scene).find((stop) => stop.key === pairKey("kept", "pause"))).toMatchObject({
			title: "Kept to Pause",
			items: [
				{ key: "value", value: "600", color: "--dd-good" },
				{ key: "source", label: "Share of source", value: "46%", aside: "Kept" },
			],
		});
	});

	it.each([
		[
			"by default: the chart's own, the outcomes theirs, and an outcome's colour runs on to its ends",
			false,
			["--dd-series-1", "--dd-good", "--dd-danger", "--dd-good", "--dd-good"],
		],
		[
			"by branch: an outcome still its own",
			true,
			["--dd-series-1", "--dd-good", "--dd-danger", "--dd-good", "--dd-good"],
		],
	])("paints the nodes %s", (_name, branches, paints) => {
		const drawn = flowChart(CANCELS, { measure: sessions, branches }, env);
		expect(of(drawn, "bar", "rect").map((bar) => bar.fill)).toEqual(paints);
	});

	it("gives each node of the second stage its own palette colour by branch, and a node where branches meet the chart's own", () => {
		const drawn = flowChart(
			{
				links: [
					{ from: "a", to: "b", value: 5 },
					{ from: "a", to: "c", value: 3 },
					{ from: "b", to: "d", value: 5 },
					{ from: "c", to: "d", value: 3 },
				],
			},
			{ measure: sessions, branches: true },
			env,
		);
		expect(of(drawn, "bar", "rect").map((bar) => [bar.key, bar.fill])).toEqual([
			["a", "--dd-series-1"],
			["b", "--dd-series-2"],
			["c", "--dd-series-3"],
			["d", "--dd-series-1"],
		]);
	});

	it("tints every ribbon in the colour of the node it leaves", () => {
		expect(of(scene, "link", "path").map((path) => [path.fill, path.opacity])).toEqual([
			["--dd-good", 0.3],
			["--dd-good", 0.3],
			["--dd-series-1", 0.3],
			["--dd-series-1", 0.3],
		]);
	});

	it("folds the smallest of a stage with too many nodes into Other, which names how many it holds", () => {
		const folded = flowChart(MANY, { measure: sessions }, sized(640, 160));
		expect(texts(folded, "name").filter((text) => text.startsWith("Other"))).toEqual([
			"Other (10) 5,750 · 61%",
		]);
		expect(folded.left?.map((thing) => thing.key)).toEqual([
			"Source 10",
			"Source 11",
			"Source 12",
			"Source 13",
			"Source 14",
			"Source 5",
			"Source 6",
			"Source 7",
			"Source 8",
			"Source 9",
		]);
		expect(folded.summary).toContain("15 nodes, 5 shown, 14 paths");
	});

	it("adds up two links between one pair, and counts the links it does not draw", () => {
		const drawn = flowChart(
			{
				links: [
					{ from: "a", to: "b", value: 2 },
					{ from: "a", to: "b", value: "3" },
					{ from: "a", to: "c", value: null },
					{ from: "a", to: "d", value: -4 },
					{ from: "a", to: "e", value: 0 },
				],
			},
			{ measure: sessions },
			env,
		);
		expect(texts(drawn, "name")).toEqual(["a 5", "b 5 · 100%"]);
		expect(drawn.summary).toBe(
			"Flow of Sessions, 2 stages, 2 nodes, 5 paths. Starts: a, 5. Ends: b, 5, 100%. No value: 1 path. Below zero, not drawn: 1 path. Zero: 1 path.",
		);
	});

	it("counts each link of zero, below zero or with no value by itself, before links between one pair are added up", () => {
		const drawn = flowChart(
			{
				links: [
					{ from: "a", to: "b", value: 4 },
					{ from: "a", to: "b", value: 0 },
					{ from: "a", to: "b", value: -1 },
					{ from: "a", to: "b", value: null },
					{ from: "a", to: "c", value: 0 },
				],
			},
			{ measure: sessions },
			env,
		);
		expect(drawn.summary).toBe(
			"Flow of Sessions, 2 stages, 2 nodes, 5 paths. Starts: a, 4. Ends: b, 4, 100%. No value: 1 path. Below zero, not drawn: 1 path. Zero: 2 paths.",
		);
	});

	it.each([
		["no link", { links: [] }, 640, 320, ["No rows"], "Flow of Sessions, 0 paths."],
		[
			"no link with a value",
			{ links: [{ from: "a", to: "b", value: null }] },
			640,
			320,
			["Every value is missing"],
			"Flow of Sessions, 1 path. No value: 1 path.",
		],
		[
			"no link above zero",
			{ links: [{ from: "a", to: "b", value: 0 }] },
			640,
			320,
			["No value above zero"],
			"Flow of Sessions, 1 path. Zero: 1 path.",
		],
		[
			"too little room",
			CANCELS,
			100,
			40,
			[],
			"Flow of Sessions, 3 stages, 5 nodes, 4 paths. Starts: Started cancel, 4,000. Ends: Left, 2,700, 68%; Discount, 700, 18%; Pause, 600, 15%. Largest path: Started cancel to Left, 2,700, 68% of all.",
		],
	])(
		"is its header and its words with %s, and says why it draws nothing where it is not for want of room",
		(_name, data, width, height, why, summary) => {
			expect(alone(data, width, height)).toEqual({
				nodes: why.map(() => "more"),
				why,
				stops: 0,
				summary,
			});
		},
	);

	it.each([
		["a link to itself", { links: [{ from: "a", to: "a", value: 1 }] }, {}, "links[0]"],
		[
			"a loop, by the link that closes it",
			{
				links: [
					{ from: "a", to: "b", value: 1 },
					{ from: "b", to: "c", value: 1 },
					{ from: "c", to: "a", value: 1 },
				],
			},
			{},
			"links[2]",
		],
		["links that are not a list", { links: "a" }, {}, "links"],
		["a link with no end", { links: [{ from: "a", value: 1 }] }, {}, "links[0].to"],
		[
			"a value that is not a number",
			{ links: [{ from: "a", to: "b", value: "many" }] },
			{},
			"links[0].value",
		],
		[
			"two nodes of one key",
			{
				links: [],
				nodes: [
					{ key: "a", label: "A" },
					{ key: "a", label: "B" },
				],
			},
			{},
			"nodes[1].key",
		],
		[
			"a tone it does not know",
			{ links: [], nodes: [{ key: "a", label: "A", tone: "great" }] },
			{},
			"nodes[0].tone",
		],
		["branches that is not true or false", { links: [] }, { branches: "yes" }, "branches"],
		["an option it does not take", { links: [] }, { colour: "red" }, "options.colour"],
	])("refuses %s", (_name, data, options, field) => {
		// A host calling from JavaScript can send any shape: the cast stands for that.
		const asked = { measure: sessions, ...options } as never;
		const draw = () => flowChart(data as FlowData, asked, env);
		expect(draw).toThrow(invalid(field));
	});
});
