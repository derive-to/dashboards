import { describe, expect, it } from "vitest";
import {
	type ChartInputError,
	ENGLISH,
	type FlowData,
	flowChart,
	measure,
	pairKey,
	type Scene,
} from "../src/index";
import { apart, env, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a flow that a law over all data cannot say: the summary's words,
// what a label and a tooltip say, which colour a node wears, how a stage with too many nodes
// folds, how the links not drawn are named, what is drawn when there is no room or nothing to
// draw, and each input refused.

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

/** The cancel flow with the host's fixed list of nodes, one of which no session reached this period. */
const LISTED: FlowData = {
	links: CANCELS.links,
	nodes: [
		{ key: "start", label: "Started cancel" },
		{ key: "kept", label: "Kept", tone: "good" },
		{ key: "left", label: "Left", tone: "bad" },
		{ key: "discount", label: "Discount" },
		{ key: "pause", label: "Pause" },
		{ key: "plan", label: "Changed plan" },
	],
};

/** A host's words for the outcome a node wears the colour of: its tone, and "nach" after one. */
const TONE_WORDS = {
	...ENGLISH,
	outcome: (tone: string, after: boolean) => `${after ? "nach " : ""}${tone}`,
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

/** A label as drawn: its name set apart from its numbers, so a name in any script cannot move them. */
const named = (name: string, numbers = "") => `\u2068${name}\u2069${numbers}`;

/** Whether a text is cut and keeps nothing of its whole to read. */
const cutUnkept = (label: { text: string; full?: string | undefined }) =>
	label.text.includes("…") && label.full === undefined;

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
			"Flow of Sessions, 3 stages, 5 nodes, 4 paths. Starts: Started cancel, 4,000. Ends: Left, 2,700, 67.5%; Discount, 700, 17.5%; Pause, 600, 15%. Largest path: Started cancel to Left, 2,700, 67.5% of all.",
		);
	});

	it("labels each node with its name, its value and its share of the first stage, the one start with no share", () => {
		expect(texts(scene, "name")).toEqual([
			named("Started cancel", " 4,000"),
			named("Kept", " 1,300 · 32.5%"),
			named("Left", " 2,700 · 67.5%"),
			named("Discount", " 700 · 17.5%"),
			named("Pause", " 600 · 15%"),
		]);
	});

	it("writes a share muted and the value in a value's weight, every label on a ring of the surface", () => {
		const label = (key: string) => of(scene, "name", "text").find((one) => one.key === key);
		const runs = (key: string) => label(key)?.runs?.map((run) => [run.fill, run.weight]);
		expect([label("kept")?.halo, label("pause")?.halo]).toEqual([true, true]);
		expect(runs("kept")).toEqual([
			[undefined, undefined],
			[undefined, 600],
			["--dd-muted", undefined],
		]);
		expect(runs("pause")).toEqual([
			[undefined, undefined],
			[undefined, 600],
			["--dd-muted", undefined],
		]);
	});

	it("sets a name in any script apart from its numbers, so they read as one run", () => {
		const drawn = flowChart(
			{
				links: [
					{ from: "Reason", to: "\u0627\u0644\u0633\u0639\u0631", value: 500 },
					{ from: "Reason", to: "Japan", value: 300 },
					{ from: "\u0627\u0644\u0633\u0639\u0631", to: "\u05D7\u05E1\u05E8", value: 200 },
				],
			},
			{ measure: sessions },
			sized(1200, 320),
		);
		expect(texts(drawn, "name")).toEqual([
			named("Reason", " 800"),
			named("\u0627\u0644\u0633\u0639\u0631", " 500 · 62.5%"),
			named("Japan", " 300 · 37.5%"),
			named("\u05D7\u05E1\u05E8", " 200 · 25%"),
		]);
	});

	it("writes a node with more out than in by its value alone: its share would be more than the whole", () => {
		const drawn = flowChart(
			{
				links: [
					{ from: "Visits", to: "Signups", value: 100 },
					{ from: "Signups", to: "Paid", value: 300 },
				],
			},
			{ measure: sessions },
			env,
		);
		expect(texts(drawn, "name")).toEqual([
			named("Visits", " 100"),
			named("Signups", " 300"),
			named("Paid", " 300"),
		]);
		expect(stopsOf(drawn).find((stop) => stop.key === "Paid")?.items).toHaveLength(2);
		expect(drawn.summary).toBe(
			"Flow of Sessions, 3 stages, 3 nodes, 2 paths. Starts: Visits, 100. Ends: Paid, 300. Largest path: Signups to Paid, 300.",
		);
	});

	it("places a node by every link given: one only a link of zero enters is no start, and holds no share of all with more out than in", () => {
		const drawn = flowChart(
			{
				links: [
					{ from: "Visited", to: "Bounced", value: 10 },
					{ from: "Visited", to: "Trial", value: 0 },
					{ from: "Trial", to: "Paid", value: 4 },
				],
			},
			{ measure: sessions },
			sized(560, 240),
		);
		expect(texts(drawn, "name")).toEqual([
			named("Visited", " 10"),
			named("Bounced", " 10 · 100%"),
			named("Trial", " 4"),
			named("Paid", " 4 · 40%"),
		]);
		expect(drawn.summary).toBe(
			"Flow of Sessions, 3 stages, 4 nodes, 3 paths. Starts: Visited, 10. Ends: Bounced, 10, 100%; Paid, 4, 40%. Largest path: Visited to Bounced, 10, 100% of all. Zero: Visited to Trial.",
		);
	});

	it("tells a pointer a node's value, its share of all and of the node it came from", () => {
		expect(stopsOf(scene).find((stop) => stop.key === "discount")).toMatchObject({
			title: "Discount",
			items: [
				{ key: "value", label: "Sessions", value: "700" },
				{ key: "share", label: "Share of all", value: "17.5%" },
				{ key: "source", label: "Share of source", value: "53.85%", aside: "Kept" },
			],
		});
	});

	it("tells a pointer no share of source for a node fed by a stage and by one it skipped, as what reached the later one is inside the earlier", () => {
		// 1,000 open the cancel page; 600 see an offer; of those 250 keep and 350 cancel; 400
		// cancel from the page itself. Kept came from the offer alone: 250 of 600 is 41.67%. The 750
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
			{ key: "source", label: "Share of source", value: "41.67%", aside: "Saw offer" },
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
					{ from: "a", to: "c", value: "1" },
					{ from: "a", to: "d", value: "0.5" },
				],
			},
			{ measure: measure("Revenue") },
			env,
		);
		const valueAt = (key: string) =>
			stopsOf(exact)
				.find((stop) => stop.key === key)
				?.items.find((item) => item.key === "value")?.value;
		expect(valueAt(pairKey("a", "b"))).toBe("9,007,199,254,740,993.25");
		expect(valueAt("a")).toBe("9,007,199,254,740,994.75");
		expect(texts(exact, "name")[0]).toBe(named("a", " 9,007,199,254,740,994.75"));
		expect(exact.summary).toContain("Starts: a, 9,007,199,254,740,994.75.");
		expect(exact.summary).toContain("Largest path: a to b, 9,007,199,254,740,993.25");
	});

	it("tells a pointer a path's value and its share of the node it left", () => {
		expect(stopsOf(scene).find((stop) => stop.key === pairKey("kept", "pause"))).toMatchObject({
			title: "Kept to Pause",
			items: [
				{ key: "value", value: "600", color: "--dd-good" },
				{ key: "source", label: "Share of source", value: "46.15%", aside: "Kept" },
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

	it("says beside each node in an outcome's colour which outcome, its own or the one it came after, in words a host may give", () => {
		const notes = (drawn: Scene) => stopsOf(drawn).map((stop) => [stop.title, stop.note]);
		expect(notes(scene).slice(0, 5)).toEqual([
			["Started cancel", undefined],
			["Kept", "better outcome"],
			["Left", "worse outcome"],
			["Discount", "after a better outcome"],
			["Pause", "after a better outcome"],
		]);
		const told = flowChart(CANCELS, { measure: sessions }, { ...env, words: TONE_WORDS });
		expect(notes(told).slice(2, 4)).toEqual([
			["Left", "bad"],
			["Discount", "nach good"],
		]);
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
		expect(texts(folded, "name").filter((text) => text.includes("Other"))).toEqual([
			named("Other (10)", " 5,750 · 60.85%"),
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

	it("names the links it does not draw under the plot, by why", () => {
		const drawn = flowChart(
			{
				links: [
					{ from: "a", to: "b", value: "5" },
					{ from: "a", to: "c", value: null },
					{ from: "a", to: "d", value: -4 },
					{ from: "a", to: "e", value: 0 },
				],
			},
			{ measure: sessions },
			env,
		);
		expect(texts(drawn, "name")).toEqual([named("a", " ≥ 5"), named("b", " 5")]);
		expect(texts(drawn, "more")).toEqual([
			`No value: ${apart("a to c")}. Below zero: ${apart("a to d")}. Zero: ${apart("a to e")}`,
		]);
		expect(drawn.summary).toBe(
			"Flow of Sessions, 2 stages, 2 nodes, 4 paths. Starts: a, at least 5. Ends: b, 5. No value: a to c. Below zero: a to d, −4. Zero: a to e.",
		);
	});

	it("refuses two links of one pair, naming both: a query that repeats a pair is never added up in silence", () => {
		const twice = () =>
			flowChart(
				{
					links: [
						{ from: "a", to: "b", value: 4 },
						{ from: "a", to: "c", value: 1 },
						{ from: "a", to: "b", value: null },
					],
				},
				{ measure: sessions },
				env,
			);
		expect(twice).toThrow(invalid("links[2]"));
		expect(twice).toThrow(
			'links[2]: Expected one link for each pair of nodes; links[0] already goes from "a" to "b".',
		);
	});

	it("names a link it does not draw by its nodes' names, a node no drawn path reaches too, in the reader's table with why", () => {
		const drawn = flowChart(
			{
				nodes: [
					{ key: "start", label: "Started" },
					{ key: "escalated", label: "Escalated" },
				],
				links: [
					{ from: "start", to: "left", value: 2700 },
					{ from: "start", to: "kept", value: 1300 },
					{ from: "start", to: "escalated", value: null },
					{ from: "kept", to: "refund", value: -40 },
					{ from: "kept", to: "paused", value: 0 },
					{ from: "kept", to: "discount", value: 700 },
				],
			},
			{ measure: sessions },
			env,
		);
		expect(texts(drawn, "more")).toEqual([
			`No value: ${apart("Started to Escalated")}. Below zero: ${apart("kept to refund")}. Zero: ${apart("kept to paused")}`,
		]);
		expect(drawn.summary).toBe(
			"Flow of Sessions, 3 stages, 4 nodes, 6 paths. Starts: Started, at least 4,000. Ends: left, 2,700; discount, 700. Largest path: Started to left, 2,700. No value: Started to Escalated. Below zero: kept to refund, −40. Zero: kept to paused.",
		);
		expect(drawn.hover?.unseen).toEqual([
			{
				key: expect.any(String) as string,
				title: "kept to paused",
				items: [
					{ key: "value", value: "0" },
					{ key: "share", value: "0%" },
				],
			},
			{
				key: expect.any(String) as string,
				title: "kept to refund",
				items: [
					{ key: "value", value: "−40" },
					{ key: "share", value: "below zero, not drawn" },
				],
			},
			{
				key: expect.any(String) as string,
				title: "Started to Escalated",
				items: [{ key: "share", value: "no value" }],
			},
		]);
		expect(drawn.hover?.columns).toEqual([
			{ key: "value", label: "Sessions" },
			{ key: "share", label: "Share of all" },
			{ key: "source", label: "Share of source" },
		]);
	});

	it("writes a node a path with no value leaves as at least its known paths, with no share of it, and the shares it is not part of", () => {
		const drawn = flowChart(
			{ ...CANCELS, links: [...CANCELS.links, { from: "kept", to: "plan", value: null }] },
			{ measure: sessions },
			env,
		);
		expect(texts(drawn, "name")).toEqual([
			named("Started cancel", " 4,000"),
			named("Kept", " ≥ 1,300"),
			named("Left", " 2,700 · 67.5%"),
			named("Discount", " 700 · 17.5%"),
			named("Pause", " 600 · 15%"),
		]);
		const items = (key: string) => stopsOf(drawn).find((stop) => stop.key === key)?.items;
		expect(items("kept")).toMatchObject([{ key: "value", value: "at least 1,300" }]);
		expect(items("kept")).toHaveLength(1);
		// What came from Kept is a share of a whole that is only known to be at least its value.
		expect(items("discount")).toHaveLength(2);
		expect(items(pairKey("kept", "pause"))).toHaveLength(1);
		expect(items(pairKey("start", "kept"))).toMatchObject([
			{ key: "value", value: "1,300" },
			{ key: "source", value: "32.5%" },
		]);
		expect(drawn.summary).toBe(
			"Flow of Sessions, 3 stages, 5 nodes, 5 paths. Starts: Started cancel, 4,000. Ends: Left, 2,700, 67.5%; Discount, 700, 17.5%; Pause, 600, 15%. Largest path: Started cancel to Left, 2,700, 67.5% of all. Known only in part: Kept, at least 1,300. No value: Kept to plan.",
		);
	});

	it("draws a flow of more paths than a call takes as arguments", () => {
		const links = Array.from({ length: 130_000 }, (_v, i) => ({
			from: `Source ${String(i)}`,
			to: "End",
			value: 1 + (i % 7),
		}));
		const drawn = flowChart({ links }, { measure: sessions }, env);
		expect(drawn.summary).toContain("2 stages, 130,001 nodes, 11 shown, 130,000 paths");
	});

	it.each([
		["no link", { links: [] }, 640, 320, ["No rows"], "Flow of Sessions, 0 paths."],
		[
			"no link with a value",
			{ links: [{ from: "a", to: "b", value: null }] },
			640,
			320,
			["Every value is missing"],
			"Flow of Sessions, 1 path. No value: a to b.",
		],
		[
			"no link above zero",
			{ links: [{ from: "a", to: "b", value: 0 }] },
			640,
			320,
			["No value above zero"],
			"Flow of Sessions, 1 path. Zero: a to b.",
		],
		[
			"too little room",
			CANCELS,
			100,
			40,
			["Too small to draw"],
			"Flow of Sessions, 3 stages, 5 nodes, 4 paths. Starts: Started cancel, 4,000. Ends: Left, 2,700, 67.5%; Discount, 700, 17.5%; Pause, 600, 15%. Largest path: Started cancel to Left, 2,700, 67.5% of all.",
		],
	])(
		"is its header and its words with %s, and says why it draws nothing",
		(_name, data, width, height, why, summary) => {
			expect(alone(data, width, height)).toEqual({
				nodes: why.map(() => "more"),
				why,
				stops: 0,
				summary,
			});
		},
	);

	it("draws no path and writes no share of an average, which does not add up, and says why", () => {
		const minutes = measure("Avg minutes", { additive: false });
		const drawn = flowChart(CANCELS, { measure: minutes }, env);
		expect(texts(drawn, "more")).toEqual(["These values do not add up to a whole"]);
		expect(stopsOf(drawn)).toEqual([]);
		expect(drawn.summary).toBe(
			"Flow of Avg minutes, 3 stages, 5 nodes, 4 paths. Its values do not add up to a whole, so no path is drawn.",
		);
	});

	it.each([
		[
			"a phone",
			{
				links: [
					{ from: "started", to: "kept", value: 1300 },
					{ from: "started", to: "left", value: 2700 },
					{ from: "kept", to: "discount", value: 700 },
					{ from: "kept", to: "pause", value: 400 },
				],
				nodes: [
					{ key: "started", label: "Started cancel" },
					{ key: "kept", label: "Kept" },
					{ key: "left", label: "Left" },
					{ key: "discount", label: "Took a discount" },
					{ key: "pause", label: "Paused" },
				],
			},
			343,
		],
		[
			"a card, under names far too long for it",
			{
				links: [
					{ from: "a", to: "b", value: 1300 },
					{ from: "a", to: "c", value: 2700 },
					{ from: "b", to: "d", value: 700 },
				],
				nodes: [
					{ key: "a", label: "A very long reason name that goes on and on past sixty chars" },
					{ key: "b", label: "إلغاء بسبب السعر المرتفع" },
					{ key: "c", label: "価格が高すぎる理由" },
					{ key: "d", label: "מחיר גבוה מדי" },
				],
			},
			640,
		],
	])(
		"on %s, keeps each label's value and cuts its name first, the whole name kept to read",
		(_case, data, width) => {
			const drawn = flowChart(data, { measure: sessions, title: "Cancel flow" }, sized(width, 240));
			const labels = of(drawn, "name", "text");
			expect(labels).toHaveLength(data.nodes.length);
			expect(labels.filter((label) => !/\d/u.test(label.text))).toEqual([]);
			expect(labels.filter((label) => cutUnkept(label))).toEqual([]);
		},
	);

	it("names a node listed only for its outcome by its key, in its outcome's colour, and one no link has by its key under the plot", () => {
		const drawn = flowChart(
			{
				links: [{ from: "start", to: "kept", value: 5 }],
				nodes: [
					{ key: "kept", tone: "good" },
					{ key: "lost", tone: "bad" },
				],
			},
			{ measure: sessions },
			env,
		);
		expect(texts(drawn, "name")).toEqual([named("start", " 5"), named("kept", " 5 · 100%")]);
		expect(of(drawn, "bar", "rect").map((bar) => bar.fill)).toEqual(["--dd-series-1", "--dd-good"]);
		expect(texts(drawn, "more")).toEqual([`No paths: ${apart("lost")}`]);
	});

	it("shows a misspelt node key: the node drawn under its own key, and the name given named under the plot as having no paths", () => {
		const drawn = flowChart(
			{
				links: [{ from: "start", to: "kept", value: 5 }],
				nodes: [{ key: "kpet", label: "Kept", tone: "good" }],
			},
			{ measure: sessions },
			env,
		);
		expect(texts(drawn, "name")).toEqual([named("start", " 5"), named("kept", " 5 · 100%")]);
		expect(texts(drawn, "more")).toEqual([`No paths: ${apart("Kept")}`]);
		expect(drawn.summary).toBe(
			"Flow of Sessions, 2 stages, 2 nodes, 1 path. Starts: start, 5. Ends: kept, 5, 100%. No paths: Kept.",
		);
	});

	it("draws a flow whose host lists a node no link has, and names that node under the plot, in the summary and in its table", () => {
		const drawn = flowChart(LISTED, { measure: sessions }, env);
		expect(texts(drawn, "name")).toHaveLength(5);
		expect(texts(drawn, "more")).toEqual([`No paths: ${apart("Changed plan")}`]);
		expect(drawn.summary).toContain(
			"Largest path: Started cancel to Left, 2,700, 67.5% of all. No paths: Changed plan.",
		);
		expect(drawn.hover?.unseen).toEqual([
			{ key: "plan", title: "Changed plan", items: [{ key: "share", value: "no paths" }] },
		]);
	});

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
		["a palette place between two", { links: [] }, { slot: 1.5 }, "slot"],
		["a palette place below the first", { links: [] }, { slot: -1 }, "slot"],
		["a palette place past the last", { links: [] }, { slot: 6 }, "slot"],
		["a palette place given as text", { links: [] }, { slot: "1" }, "slot"],
	])("refuses %s", (_name, data, options, field) => {
		// A host calling from JavaScript can send any shape: the cast stands for that.
		const asked = { measure: sessions, ...options } as never;
		const draw = () => flowChart(data as FlowData, asked, env);
		expect(draw).toThrow(invalid(field));
	});
});
