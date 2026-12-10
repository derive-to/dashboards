import { describe, expect, it } from "vitest";
import { unnamedColours } from "../laws/scene-reads";
import {
	ChartInputError,
	type Env,
	INK,
	MUTED,
	measure,
	type PartRow,
	type PartsOptions,
	partsChart,
	type Scene,
} from "../src/index";
import { MARK } from "../src/theme";
import { env, first, of, sized, stopsOf } from "./helpers";

// One case for each rule of a parts chart's names under its bar, and of its leaders' colour in
// both arrangements: where the bar and the names go, the rungs the names step down as the room
// gets less, where a leader starts and what it wears, where the total and the rows go, what
// stays as it is with names over, and the option it refuses.

const cancels = measure("Cancellations", { whole: true });

const REASONS: PartRow[] = [
	{ label: "Too expensive", value: 1240 },
	{ label: "Missing features", value: 590 },
	{ label: "Switched tools", value: 410 },
	{ label: "Not using it", value: 280 },
	{ label: "Bugs", value: 170 },
];

/** Four plans, the first two too small for a whole label over their own segment in a narrow box. */
const PLANS: PartRow[] = [
	{ label: "Starter", value: 42_300 },
	{ label: "Growth", value: 118_900 },
	{ label: "Scale", value: 206_400 },
	{ label: "Enterprise", value: 331_000 },
];

/** Nine sources, the last three past the palette and too thin to point at. */
const SOURCES: PartRow[] = [
	{ label: "Organic", value: 48_200 },
	{ label: "Direct", value: 21_900 },
	{ label: "Referral", value: 9400 },
	{ label: "Paid", value: 7600 },
	{ label: "Newsletter", value: 3100 },
	{ label: "Social", value: 2300 },
	{ label: "Partners", value: 640 },
	{ label: "Podcasts", value: 210 },
	{ label: "Events", value: 120 },
];

/** Six near-even regions: on two lines each label stands over its own segment. */
const REGIONS: PartRow[] = ["North", "South", "East", "West", "Central", "Islands"].map(
	(label, i) => ({ label, value: 300 - i * 10 }),
);

type Names = NonNullable<PartsOptions["names"]>;

const chart = (rows: readonly PartRow[], names: Names | undefined, at: Env = env) =>
	partsChart(rows, { measure: cancels, ...(names === undefined ? {} : { names }) }, at);

/** The bar's first segment: every segment is as tall and stands at the same height. */
const barOf = (scene: Scene) => first(of(scene, "bar", "rect"));

/** The labels beside the bar: their names, and their lines of numbers. A row's words are set from the left. */
const labelNames = (scene: Scene) => of(scene, "name", "text").filter((t) => t.anchor === "middle");
const labelShares = (scene: Scene) =>
	of(scene, "share", "text").filter((t) => t.anchor === "middle");
const rowNames = (scene: Scene) => of(scene, "name", "text").filter((t) => t.anchor !== "middle");

/** Each label beside the bar: its key, where it is across, the heights of its name and its numbers, and its name's top. */
function labelsAt(scene: Scene) {
	const shares = new Map(labelShares(scene).map((t) => [t.key, t.y]));
	return labelNames(scene).map((t) => ({
		key: t.key,
		x: t.x,
		name: t.y,
		share: shares.get(t.key) ?? Number.NaN,
		top: t.y - t.size / 2,
	}));
}

/** The middle of each label's two lines. */
const middlesOf = (scene: Scene) => labelsAt(scene).map((label) => (label.name + label.share) / 2);

/** The top of the name of a part's label. */
const nameTop = (scene: Scene, key: string | undefined) =>
	first(labelsAt(scene).filter((label) => label.key === key)).top;

/** Every colour a scene's words are written in that is neither ink nor the quiet grey, and how many words it has. */
function wordsOffInk(scene: Scene) {
	const fills = scene.nodes.flatMap((node) =>
		node.kind === "text" ? [node.fill, ...(node.runs ?? []).map((run) => run.fill ?? INK)] : [],
	);
	return { words: fills.length, off: fills.filter((fill) => fill !== INK && fill !== MUTED) };
}

/** The rung of the ladder a scene's names are on: its lines of labels, their form, and its rows. */
function rungOf(scene: Scene) {
	const labels = labelNames(scene);
	const full = labelShares(scene).some((t) => t.text.includes("·"));
	return {
		lines: new Set(labels.map((t) => t.y)).size,
		form: labels.length === 0 ? "none" : full ? "full" : "short",
		rows: rowNames(scene).length,
	};
}

/** A leader as read off the picture: its two ends, whether it turns, and what it is drawn with. */
function leadersOf(scene: Scene) {
	return of(scene, "leader", "path").map((path) => {
		const points = [...path.d.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/gu)].map((m) => ({
			x: Number(m[1]),
			y: Number(m[2]),
		}));
		const [from, to] = [first(points), first(points.toReversed())];
		return {
			from,
			to,
			turns: Math.abs(from.x - to.x) >= 0.5,
			key: path.key,
			stroke: path.stroke,
			strokeWidth: path.strokeWidth,
		};
	});
}

/** The segment a point across the bar is on. */
const segmentAt = (scene: Scene, x: number) =>
	first(of(scene, "bar", "rect").filter((bar) => x >= bar.x - 0.1 && x <= bar.x + bar.width + 0.1));

describe("a parts chart with its names under the bar", () => {
	it("stands the bar at the top of its room and names every part under it; over, every name is above the bar", () => {
		const under = chart(REASONS, "under");
		const over = chart(REASONS, "over");
		const foot = barOf(under).y + barOf(under).height;
		expect(barOf(under).y).toBe(0);
		expect(under.plot).toMatchObject({ y: 0, height: barOf(under).height });
		expect(labelNames(under).map((t) => t.text)).toEqual(REASONS.map((part) => part.label));
		expect(labelNames(under).every((t) => t.y > foot)).toBe(true);
		expect(labelShares(over).every((t) => t.y < barOf(over).y)).toBe(true);
	});

	it("stands the bar right under a header", () => {
		const options = { title: "Why customers cancel", measure: cancels };
		const under = partsChart(REASONS, { ...options, names: "under" }, env);
		const rows = partsChart(REASONS, options, sized(240, 240));
		// With names over, only a bar with no labels stands at the top of its room: a narrow box's.
		expect(labelNames(rows)).toEqual([]);
		expect(barOf(under).y).toBe(barOf(rows).y);
	});

	it("writes each label as it is written over the bar: its name, and under it its share and value", () => {
		const under = chart(REASONS, "under");
		const over = chart(REASONS, "over");
		expect(labelNames(under).map((t) => t.text)).toEqual(labelNames(over).map((t) => t.text));
		expect(labelShares(under).map((t) => t.text)).toEqual(labelShares(over).map((t) => t.text));
		expect(labelsAt(under).map((label) => label.name < label.share)).toEqual(
			REASONS.map(() => true),
		);
	});

	it("sets its labels as far under the bar as they are over it, at the same places across", () => {
		const under = chart(REASONS, "under");
		const over = chart(REASONS, "over");
		const foot = barOf(under).y + barOf(under).height;
		expect(middlesOf(under).map((y) => y - foot)).toEqual(
			middlesOf(over).map((y) => barOf(over).y - y),
		);
		expect(labelsAt(under).map((label) => label.x)).toEqual(labelsAt(over).map((label) => label.x));
	});

	it.each([
		{ rung: "one line", rows: REASONS, at: sized(640, 320), lines: 1, form: "full", table: 0 },
		{ rung: "two lines", rows: REGIONS, at: sized(360, 300), lines: 2, form: "full", table: 0 },
		{ rung: "short names", rows: PLANS, at: sized(420, 100), lines: 1, form: "short", table: 0 },
		{
			rung: "short names on two lines",
			rows: REASONS,
			at: sized(420, 300),
			lines: 2,
			form: "short",
			table: 0,
		},
		// Its far line's leaders would turn across over the names next to the bar.
		{
			rung: "rows past many parts",
			rows: SOURCES,
			at: sized(420, 300),
			lines: 0,
			form: "none",
			table: 7,
		},
		{ rung: "rows", rows: REASONS, at: sized(280, 240), lines: 0, form: "none", table: 5 },
	])(
		"steps its names down as over the bar, to $rung in a box of $at.width by $at.height",
		({ rows, at, lines, form, table }) => {
			const owed = { lines, form, rows: table };
			expect(rungOf(chart(rows, "over", at))).toEqual(owed);
			expect(rungOf(chart(rows, "under", at))).toEqual(owed);
		},
	);

	it("runs each leader from the bar's lower edge, on its own segment, down to just over its label's name", () => {
		const scene = chart(REASONS, "under", sized(520, 320));
		const foot = barOf(scene).y + barOf(scene).height;
		const leaders = leadersOf(scene);
		expect(leaders.length).toBeGreaterThan(0);
		for (const leader of leaders) {
			expect(leader.to.y).toBe(foot);
			expect(leader.from.y).toBeGreaterThan(foot);
			// A leader stops a hair over the top of the name of its own segment's label.
			const top = nameTop(scene, segmentAt(scene, leader.to.x).key);
			expect(top - leader.from.y).toBeCloseTo(2, 5);
		}
	});

	it("writes the total under the labels, at the bar's right end", () => {
		const scene = chart(REASONS, "under", sized(640, 200));
		const total = first(of(scene, "value", "text"));
		expect(total).toMatchObject({ text: "Total 2,690", x: 640, anchor: "end" });
		expect(labelShares(scene).every((t) => total.y > t.y + t.size / 2)).toBe(true);
	});

	it("names a part with no segment in a row under the labels", () => {
		const scene = chart([...REASONS, { label: "Refunds", value: null }], "under", sized(640, 260));
		const row = first(rowNames(scene));
		expect(row.text).toBe("Refunds");
		expect(labelShares(scene).every((t) => row.y > t.y + t.size / 2)).toBe(true);
	});

	it("says the same and shows a pointer the same as with names over, each stop on its segment where the bar now stands", () => {
		const under = chart(SOURCES, "under");
		const over = chart(SOURCES, "over");
		const said = (scene: Scene) =>
			stopsOf(scene).map((stop) => ({
				key: stop.key,
				title: stop.title,
				items: stop.items.map(({ key, label, value, aside }) => ({ key, label, value, aside })),
			}));
		expect(under.summary).toBe(over.summary);
		expect(said(under)).toEqual(said(over));
		expect(under.left).toEqual(over.left);
		expect(stopsOf(under).map((stop) => stop.mark)).toEqual(
			of(under, "bar", "rect").map(({ x, y, width, height }) => ({ x, y, width, height })),
		);
	});

	it("asks for the height it asks for with names over", () => {
		const asked = (names: Names) => chart(REASONS, names, { ...env, sizing: true }).natural;
		expect(asked("under")).toBe(asked("over"));
		expect(asked("under")).toBeGreaterThan(0);
	});

	it("draws a narrow box's bar and rows as it does with names over: with no label, there is nothing to set under", () => {
		const at = sized(240, 210);
		expect(chart(REASONS, "under", at)).toEqual(chart(REASONS, "over", at));
	});

	it.each(["inside", "below", "", true, 1])("refuses names: %j", (names) => {
		// A JavaScript caller can send what the types do not allow: the chart names the field.
		const call = () => partsChart(REASONS, { measure: cancels, names } as never, env);
		expect(call).toThrow(ChartInputError);
		expect(call).toThrow("names");
	});
});

describe("a parts chart's names", () => {
	it("are over the bar unless asked under: names over is the chart with no names given", () => {
		for (const at of [env, sized(520, 320), sized(420, 300), sized(240, 210)])
			expect(chart(SOURCES, "over", at)).toEqual(chart(SOURCES, undefined, at));
	});
});

describe.each(["over", "under"] as const)("a parts chart's leaders, names %s", (names) => {
	// Five labels on one line in a box too narrow for each to stand over its own segment: some
	// slide off theirs and turn back to it, the others are tied by a straight tick.
	const scene = chart(REASONS, names, sized(520, 320));
	const leaders = leadersOf(scene);
	const turned = leaders.filter((leader) => leader.turns);
	const straight = leaders.filter((leader) => !leader.turns);

	it("draws the leader of a label that had to move in its own part's colour, at the context weight, under its part's key", () => {
		expect(turned.length).toBeGreaterThan(0);
		for (const leader of turned) {
			const segment = segmentAt(scene, leader.to.x);
			expect(leader).toMatchObject({
				stroke: segment.fill,
				strokeWidth: MARK.context,
				key: segment.key,
			});
		}
	});

	it("keeps a leader that runs straight the grey hairline it was, under no key", () => {
		expect(straight.length).toBeGreaterThan(0);
		for (const leader of straight)
			expect(leader).toMatchObject({ stroke: MUTED, strokeWidth: MARK.hair, key: undefined });
	});

	it("keeps every word in ink or the quiet grey: no name or number takes its part's colour", () => {
		const { words, off } = wordsOffInk(scene);
		expect(words).toBeGreaterThan(0);
		expect(off).toEqual([]);
	});
});

it.each(["over", "under"] as const)(
	"keeps every segment named when a chart with labels %s gains room",
	(names) => {
		const channels: PartRow[] = Array.from({ length: 8 }, (_, i) => ({
			label: `Revenue channel ${i + 1}`,
			value: 11000 + i * 100,
		}));
		const rows = [...channels, { label: "Pending", value: null }];
		const header = {
			title: "Monthly revenue",
			subtitle: "By channel",
			source: "Ledger",
			measure: measure("Value"),
			names,
		};
		const small = partsChart(rows, header, sized(240, 240));
		expect(stopsOf(small)).toHaveLength(0);
		expect(small.nodes).toContainEqual(
			expect.objectContaining({ kind: "text", text: "Too small to draw" }),
		);
		const larger = partsChart(rows, header, sized(240, 252));
		expect(stopsOf(larger)).toHaveLength(7);
		expect(unnamedColours(larger, "name")).toEqual([]);
	},
);
