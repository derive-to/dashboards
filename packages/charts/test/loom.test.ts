import { describe, expect, it } from "vitest";
import {
	type ChartInputError,
	type ChordData,
	loomChart,
	measure,
	pairKey,
	type Scene,
} from "../src/index";
import { env, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a loom that a law over all data cannot say: its words, the order of
// its two sides, what a name and a tooltip say, which colour a piece and a ribbon wear, the words
// over its sides, what is drawn when there is no room or nothing to draw, and each input refused.

const customers = measure("Customers", { whole: true });

const PLANS = ["free", "starter", "team"];
/** Customers on each plan last year, by the plan they are on this year. */
const MOVES: Record<string, readonly number[]> = {
	free: [4100, 270, 80],
	starter: [120, 2300, 310],
	team: [50, 30, 4204],
};
const YEAR: ChordData = {
	links: PLANS.flatMap((from) =>
		PLANS.map((to, i) => ({ from, to, value: MOVES[from]?.[i] ?? 0 })),
	),
	nodes: [
		{ key: "free", label: "Free" },
		{ key: "starter", label: "Starter" },
		{ key: "team", label: "Team" },
	],
};

/** Trials by where they came from and how they ended: no thing on both sides. */
const TRIALS: ChordData = {
	links: [
		{ from: "search", to: "converted", value: 300 },
		{ from: "search", to: "churned", value: 500 },
		{ from: "referral", to: "converted", value: 400 },
		{ from: "referral", to: "churned", value: 100 },
		{ from: "events", to: "converted", value: 60 },
	],
};

const drawn = (data: ChordData, room = env) =>
	loomChart(data, { measure: customers, fromLabel: "Last year", toLabel: "This year" }, room);

/** The pieces' keys, top to bottom down each side, by their middle's height. */
function sides(scene: Scene) {
	const stops = stopsOf(scene).filter((stop) => stop.items[0]?.key !== "value");
	const left = stops.filter((stop) => stop.items[0]?.key === "sent");
	const right = stops.filter((stop) => stop.items[0]?.key === "received");
	const down = (list: typeof stops) => list.toSorted((a, b) => a.y - b.y).map((stop) => stop.title);
	return { left: down(left), right: down(right) };
}

/** Vitest types its asymmetric matcher as any; toThrow reads the error's name and field. */
const invalid = (field: string): Pick<ChartInputError, "field" | "name"> =>
	expect.objectContaining({ name: "ChartInputError", field }) as Pick<
		ChartInputError,
		"field" | "name"
	>;

describe("a loom", () => {
	const scene = drawn(YEAR);

	it("measures each label only once per font when trying radii and folds", () => {
		const calls: string[] = [];
		const links = Array.from({ length: 7 }, (_, i) => ({
			from: `Sender label with a few more words ${String(i)}`,
			to: `Receiver ${String(i % 3)}`,
			value: 5 + i,
		}));
		loomChart(
			{ links },
			{ measure: customers },
			{
				...env,
				width: 470,
				height: 400,
				measure(text, font) {
					const key = JSON.stringify([font, text]);
					calls.push(key);
					return env.measure(text, font);
				},
			},
		);
		const distinct = new Set(calls);
		expect(distinct.size).toBeGreaterThan(7);
		expect(calls.length).toBeLessThanOrEqual(distinct.size * 2);
	});

	it("says how much went in all, the largest link, and the largest that moved", () => {
		expect(scene.summary).toBe(
			"Loom chart of Customers, Last year to This year, 3 nodes, 9 paths. 11,464 in all. Most: Team to Team, 4,204. Most that moved: Starter to Team, 310.",
		);
	});

	it("draws a thing to itself as an ordinary ribbon", () => {
		const keys = of(scene, "link", "path").map((path) => path.key);
		expect(keys).toContain(pairKey("team", "team"));
		expect(keys).toHaveLength(9);
	});

	it("stands both sides in one order where they name the same things: the host's", () => {
		expect(sides(scene)).toEqual({
			left: ["Free", "Starter", "Team"],
			right: ["Free", "Starter", "Team"],
		});
	});

	it("stands both sides in one order by what each sends where the host lists none", () => {
		const unlisted = drawn({ links: YEAR.links });
		expect(sides(unlisted)).toEqual({
			left: ["free", "team", "starter"],
			right: ["free", "team", "starter"],
		});
	});

	it("stands each side largest at the top where the sides name no thing alike", () => {
		expect(sides(drawn(TRIALS))).toEqual({
			left: ["search", "referral", "events"],
			right: ["converted", "churned"],
		});
	});

	it("gives a thing on both sides one colour, and a receiver that sends nothing grey", () => {
		const fills = new Map(of(scene, "bar", "path").map((path) => [path.key, path.fill]));
		expect(fills.get("team")).toBe(fills.get(pairKey("", "team")));
		const trials = new Map(of(drawn(TRIALS), "bar", "path").map((path) => [path.key, path.fill]));
		expect([trials.get(pairKey("", "converted")), trials.get(pairKey("", "churned"))]).toEqual([
			"--dd-other",
			"--dd-other",
		]);
	});

	it("blends a ribbon between two things of their own colours from its sender's to its receiver's", () => {
		const ribbon = of(scene, "link", "path").find(
			(path) => path.key === pairKey("starter", "team"),
		);
		const fills = new Map(of(scene, "bar", "path").map((path) => [path.key, path.fill]));
		expect(ribbon?.fill).toMatchObject({ blend: [fills.get("starter"), fills.get("team")] });
	});

	it("keeps a ribbon solid where it stays, or reaches a grey receiver", () => {
		const fills = new Map(of(scene, "bar", "path").map((path) => [path.key, path.fill]));
		const stay = of(scene, "link", "path").find((path) => path.key === pairKey("team", "team"));
		expect(stay?.fill).toBe(fills.get("team"));
		const trials = drawn(TRIALS);
		const search = of(trials, "bar", "path").find((path) => path.key === "search")?.fill;
		const ribbon = of(trials, "link", "path").find(
			(path) => path.key === pairKey("search", "churned"),
		);
		expect(ribbon?.fill).toBe(search);
	});

	it("writes a word over each side", () => {
		expect(texts(scene, "column")).toEqual(["Last year", "This year"]);
	});

	it("sets its names left of the left half and right of the right, with what each sent or received under it", () => {
		const names = of(scene, "name", "text");
		expect(names.map((name) => name.anchor)).toEqual([
			"end",
			"end",
			"end",
			"start",
			"start",
			"start",
		]);
		expect(texts(scene, "value")).toEqual(["4,450", "2,730", "4,284", "4,270", "2,600", "4,594"]);
	});

	it("gives a piece a stop that says all it sent or received, its side, and each link at it", () => {
		const starter = stopsOf(scene).find((stop) => stop.key === "starter");
		expect(starter).toMatchObject({ title: "Starter", note: "Last year" });
		expect(starter?.items.map((item) => [item.label, item.value])).toEqual([
			["Sent", "2,730"],
			["Starter to Free", "120"],
			["Starter to Starter", "2,300"],
			["Starter to Team", "310"],
		]);
		const received = stopsOf(scene).find((stop) => stop.key === pairKey("", "starter"));
		expect(received).toMatchObject({ title: "Starter", note: "This year" });
		expect(received?.items[0]).toMatchObject({ label: "Received", value: "2,600" });
	});

	it("gives a ribbon a stop that stands with its two pieces, its cell in the table from by to", () => {
		const stop = stopsOf(scene).find((one) => one.key === pairKey("starter", "team"));
		expect(stop).toMatchObject({
			title: "Starter to Team",
			cell: [1, 2],
			alone: [pairKey("starter", "team"), "starter", pairKey("", "team")],
		});
		expect(scene.hover?.matrix).toMatchObject({ down: "Last year", across: "This year" });
	});

	it("is read one thing at a time", () => {
		expect(scene.hover?.isolate).toBe(true);
	});

	it("draws its header and a reason for a measure that does not add up", () => {
		const average = loomChart(
			YEAR,
			{ title: "Moves", measure: measure("Avg days", { additive: false }) },
			env,
		);
		expect(texts(average, "more")).toEqual(["These values do not add up to a whole"]);
		expect(of(average, "link", "path")).toEqual([]);
	});

	it("draws its header and a reason with no room for its halves", () => {
		const tiny = drawn(YEAR, sized(160, 120));
		expect(texts(tiny, "more")).toEqual(["Too small to draw"]);
		expect(tiny.summary).toBe(scene.summary);
	});

	it("draws its halves in the least room it has, cutting a name a little where it must", () => {
		// Found by the law that a chart with room draws: the room kept for the names took the
		// halves' least height for their width, so a name just too wide to stand whole beside the
		// least halves left them undrawn though cut a little it fit.
		const one = loomChart(
			{ links: [{ from: "k0", to: "k0", value: 1 }], nodes: [{ key: "k0", label: "@@00" }] },
			{ measure: measure("Value", { currency: "USD" }), fromLabel: "Then", toLabel: "Now" },
			sized(240, 240),
		);
		expect(texts(one, "more")).toEqual([]);
		expect(of(one, "link", "path")).toHaveLength(1);
	});

	it("names in its words each link it does not draw, and why", () => {
		const hostile = drawn({
			links: [
				...YEAR.links.slice(0, 3),
				{ from: "team", to: "free", value: null },
				{ from: "team", to: "team", value: 0 },
			],
		});
		expect(hostile.summary).toBe(
			"Loom chart of Customers, Last year to This year, 3 nodes, 5 paths. At least 4,450 in all. Most: free to free, 4,100. Most that moved: free to starter, 270. No value: team to free. Zero: team to team.",
		);
	});

	it("asks for a height that turns on its width alone", () => {
		const asked = [drawn(YEAR, sized(640, 200)), drawn(YEAR, sized(640, 900))].map(
			(one) => one.natural,
		);
		expect(asked[0]).toBeDefined();
		expect(asked[1]).toBe(asked[0]);
	});

	it.each([
		["two links of one from and to", { links: [YEAR.links[0], YEAR.links[0]] }, {}, "links[1]"],
		["an option it does not take", YEAR, { branches: true }, "options.branches"],
		["a word over a side that is no text", YEAR, { fromLabel: 3 }, "fromLabel"],
		["no measure", YEAR, { measure: undefined }, "measure"],
	])("refuses %s", (_name, given, options, field) => {
		// A host calling from JavaScript can send any shape: the cast stands for that.
		const asked = { measure: customers, ...options } as never;
		expect(() => loomChart(given as never, asked, env)).toThrow(invalid(field));
	});
});
