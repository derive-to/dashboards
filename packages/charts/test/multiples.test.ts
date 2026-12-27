import { describe, expect, it } from "vitest";
import { fromJanuary } from "../laws/every-kind-cases";
import {
	type HoverStop,
	litNodes,
	measure,
	multiplesChart,
	pairKey,
	type Scene,
	type Series,
	type TimeTable,
} from "../src/index";
import { PANEL } from "../src/kinds/multiples-grid";
import { LINE, MARK, TEXT } from "../src/theme";
import { env, first, of, sized, stopsOf, table, texts } from "./helpers";

// One case for each rule small multiples keep that a law over all data cannot say: where the
// same value sits in each panel, which panels name the axes and how, what a panel's name and
// value are set in, the one colour every panel wears, what a pointer is told, the levels every
// panel is read against, and what the summary says.

const wide = sized(720, 420);

const TWO = [
	[1, 5],
	[9, 2],
];

const NINE = Array.from({ length: 9 }, (_v, i) => [100 * (i + 1), 200, 300, 400]);

/** The value axis's numbers: set from their right end beside a level line. */
const valueTicks = (scene: Scene) =>
	of(scene, "tick", "text").filter((t) => t.anchor === "end" && t.baseline === "middle");

/** The time under the panels, hung under a plot. */
const timeTicks = (scene: Scene) =>
	of(scene, "tick", "text").filter((t) => t.baseline === "hanging");

/** The plot a stop says it is in: none when it says none. */
const plotIn = (stop: HoverStop) => first(stop.plot === undefined ? [] : [stop.plot]);

/** The table with each series changed as a host might send it. */
const each = (given: TimeTable, change: (s: Series, i: number) => Series): TimeTable => ({
	...given,
	series: given.series.map((s, i) => change(s, i)),
});

/** The table with the first series' comparison period. */
const compared = (given: TimeTable): TimeTable =>
	each(given, (s, i) => (i === 0 ? { ...s, previous: [3, 4] } : s));

describe("small multiples", () => {
	it("gives each panel its own axis when not shared, and says so", () => {
		const rows = [
			[0, 500, 900, 400],
			[9000, 100, 3000, 400],
		];
		const scene = multiplesChart(table(rows), { shared: false }, wide);
		expect(scene.summary).toContain("Each panel has its own scale");
		expect(new Set(valueTicks(scene).map((t) => t.x)).size).toBe(2);
	});

	it("names the value ticks in the left column only, and the time under the lowest panels only", () => {
		const scene = multiplesChart(table(NINE), {}, env);
		expect(new Set(valueTicks(scene).map((t) => t.x)).size).toBe(1);
		expect(new Set(timeTicks(scene).map((t) => t.text))).toEqual(new Set(["Jan 2026", "Apr"]));
	});

	it("sets a panel's name as a name and its last value as a value", () => {
		const scene = multiplesChart(table([[1, 5]]), {}, wide);
		const name = first(of(scene, "name", "text"));
		const value = first(of(scene, "value", "text"));
		expect([name.size, name.fill, name.weight]).toEqual([
			TEXT.name.size,
			TEXT.name.fill,
			TEXT.name.weight,
		]);
		expect([value.size, value.fill, value.weight]).toEqual([
			TEXT.value.size,
			TEXT.value.fill,
			TEXT.value.weight,
		]);
	});

	it.each([
		{ name: "a period still running", given: table(TWO, { running: true }), note: "so far" },
		{ name: "a late start", given: table(TWO, { late: true }), note: "part of the period" },
	])("tells a pointer of $name, at each panel's point", ({ given, note }) => {
		const stops = stopsOf(multiplesChart(given, {}, wide)).filter((s) => s.note !== undefined);
		expect(stops.map((s) => [s.note, s.items.length])).toEqual([
			[note, 1],
			[note, 1],
		]);
	});

	it("says so far beside a panel's last value whose period is still running", () => {
		const running = multiplesChart(table(TWO, { running: true }), {}, wide);
		expect(texts(running, "value")).toEqual(["$5 so far", "$2 so far"]);
		expect(texts(multiplesChart(table(TWO), {}, wide), "value")).toEqual(["$5", "$2"]);
	});

	it("asked for totals, heads each panel with all its values, never the running period's alone", () => {
		const running = table([...TWO, [null, null]], { running: true });
		expect(texts(multiplesChart(running, { says: "total" }, wide), "value")).toEqual(["$6", "$11"]);
		const rates = measure("Rate", { percent: true });
		const series = running.series.map((s) => ({ ...s, measure: rates }));
		const said = texts(multiplesChart({ ...running, series }, { says: "total" }, wide), "value");
		expect(said).toEqual(["500% so far", "200% so far"]);
	});

	it("tells a pointer the comparison period's value", () => {
		const scene = multiplesChart(compared(table(TWO)), {}, wide);
		const asides = stopsOf(scene).flatMap((s) => s.items.map((i) => i.aside));
		expect(asides).toEqual(["before $3", "before $4", undefined, undefined]);
	});

	it("draws a dashed level line in every panel, named where the name fits", () => {
		const references = [{ label: "Goal", value: 250 }];
		const scene = multiplesChart(table(NINE), { references }, wide);
		const lines = of(scene, "reference", "line");
		expect(lines).toHaveLength(9);
		expect(new Set(lines.map((l) => l.dash))).toEqual(new Set([MARK.dash]));
		expect(texts(scene, "reference").every((t) => t === "Goal $250")).toBe(true);
	});

	it("says a series whose first and last values read alike began and ended there, never that it went", () => {
		const level = multiplesChart(table([[3, 9, 3]]), {}, wide);
		expect(level.summary).toContain("Series 1 began and ended at $3.");
	});

	it("says what each series did, as a line chart does, then the highest and lowest at the end", () => {
		const scene = multiplesChart(
			table([
				[1, 5],
				[9, 2],
				[4, 8],
			]),
			{},
			wide,
		);
		expect(scene.summary).toBe(
			"Small multiples of Revenue, 3 series, January 2026 to February 2026. Series 1 went from $1 to $5; Series 2 went from $9 to $2; Series 3 went from $4 to $8. Highest at the end: Series 3, $8. Lowest at the end: Series 2, $2.",
		);
	});

	it.each([
		{ name: "one series", rows: [[1, 5]], opening: "Small multiples of Revenue, January 2026" },
		{ name: "no series", rows: [], opening: "Small multiples." },
	])("says how many series only of several, with $name", ({ rows, opening }) => {
		expect(multiplesChart(table(rows), {}, wide).summary.startsWith(opening)).toBe(true);
	});

	it.each([
		{ zero: true, lines: 2 },
		{ zero: false, lines: 0 },
	])("keeps zero on every panel's axis when asked: $zero", ({ zero, lines }) => {
		const rows = [
			[900, 950, 1000],
			[920, 980, 940],
		];
		const scene = multiplesChart(table(rows), { zero }, wide);
		expect(of(scene, "zero", "line")).toHaveLength(lines);
	});

	it("names a level clear of the panel's line where it can", () => {
		const references = [{ label: "Goal", value: 5 }];
		const scene = multiplesChart(table([[5.2, 5.2, 5.2, 1, 1, 1]]), { references }, wide);
		const line = first(of(scene, "reference", "line"));
		const name = first(of(scene, "reference", "text"));
		expect([name.text, name.anchor, name.y > line.y1]).toEqual(["Goal $5", "start", true]);
	});

	it("titles its stops by bucket, and keys them by panel and bucket", () => {
		const scene = multiplesChart(table(TWO), {}, wide);
		expect(stopsOf(scene).map((s) => [s.title, s.key])).toEqual([
			["January 2026", pairKey("s0", "2026-01-01")],
			["February 2026", pairKey("s0", "2026-02-01")],
			["January 2026", pairKey("s1", "2026-01-01")],
			["February 2026", pairKey("s1", "2026-02-01")],
		]);
		expect(scene.hover?.snap).toBe("nearest");
	});

	it("lights a hairline down the lit point's own panel", () => {
		const scene = multiplesChart(table(TWO), {}, wide);
		const stop = first(stopsOf(scene).slice(2));
		const guide = first(litNodes(scene, stop).filter((n) => n.part === "guide"));
		const plot = plotIn(stop);
		expect(guide).toMatchObject({ kind: "line", y1: plot.y, y2: plot.y + plot.height });
		expect(plot).not.toEqual(scene.plot);
	});

	it("says a period still running at the end in its summary", () => {
		expect(multiplesChart(table(TWO, { running: true }), {}, wide).summary).toContain(
			"Highest at the end: Series 1, $5 so far. Lowest at the end: Series 2, $2 so far.",
		);
	});

	it("keeps every series in its table, those left out with their values too", () => {
		const seven = Array.from({ length: 7 }, (_v, i) => [10 + i, 12 + i]);
		const scene = multiplesChart(table(seven), {}, sized(400, 240));
		const matrix = scene.hover?.matrix;
		expect(matrix?.columns.map((c) => c.key)).toHaveLength(7);
		// The last column is the last series left out, Series 3: its first value is 12.
		expect(matrix?.columns.at(-1)?.label).toBe("Series 3");
		expect(matrix?.cell?.(0, 6)).toBe("$12");
	});
});

/** Why customers leave, by month: eight reasons, some too long to share a narrow panel's line. */
const REASONS = [
	"Too expensive",
	"Missing features",
	"Only needed it for a project",
	"Switching to another product",
	"Not using it enough",
	"Technical issues",
	"Customer service",
	"Other reasons",
];
const reasons = fromJanuary(
	REASONS.map((_r, i) => [0.05, 0.06 + i * 0.01, 0.07, 0.09]),
	{
		measure: measure("Share", { percent: true }),
		named: REASONS.map((label, i) => ({ key: `r${String(i)}`, label })),
	},
);

/** The height the reasons ask for in a tile of some width. */
const askedAt = (width: number) => multiplesChart(reasons, {}, sized(width, 110)).natural ?? 0;

/** The height the reasons ask for on a phone's tile, 340 wide. */
const asked = () => askedAt(340);

/** Each value's place against its panel's name: how far under it, and whether set from the same left. */
const underName = (scene: Scene) => {
	const names = of(scene, "name", "text");
	return of(scene, "value", "text").map((value, i) => ({
		down: value.y - (names[i]?.y ?? 0),
		left: value.x === names[i]?.x && value.anchor === "start",
	}));
};

describe("small multiples on a phone's tile", () => {
	it.each([
		["the height they ask for", asked],
		["the most a tile grows", () => Math.min(asked(), 560)],
	])("draw eight series in two columns of four rows at %s", (_at, height) => {
		const scene = multiplesChart(reasons, {}, sized(340, height()));
		const plots = stopsOf(scene).map((stop) => plotIn(stop));
		expect(new Set(plots.map((p) => p.x)).size).toBe(2);
		expect(new Set(plots.map((p) => p.y)).size).toBe(4);
		expect(scene.left).toBeUndefined();
	});

	it.each([300, 280, 260])(
		"still stand two across on a narrower phone's tile, %d wide, no plot thinner than the least",
		(width) => {
			const scene = multiplesChart(reasons, {}, sized(width, askedAt(width)));
			const plots = stopsOf(scene).map((stop) => plotIn(stop));
			expect(new Set(plots.map((p) => p.x)).size).toBe(2);
			expect(new Set(plots.map((p) => `${String(p.x)},${String(p.y)}`)).size).toBe(REASONS.length);
			expect(Math.min(...plots.map((p) => p.width))).toBeGreaterThanOrEqual(PANEL.thinnest);
			expect(scene.left).toBeUndefined();
		},
	);

	it("give every name a line of its own, the value under it, when one does not fit beside its value", () => {
		const scene = multiplesChart(reasons, {}, sized(340, 560));
		expect(underName(scene)).toEqual(REASONS.map(() => ({ down: LINE.name, left: true })));
	});
});

describe("a marked span on small multiples", () => {
	it("is shaded in every panel and named in none; a moment of no length is not drawn", () => {
		const given = table(TWO);
		const [jan, feb] = given.x.buckets.map((bucket) => bucket.from);
		const events = [
			{ at: Number(jan), to: Number(feb), label: "Launch week" },
			{ at: Number(feb), label: "Outage" },
		];
		const scene = multiplesChart(given, { events }, wide);
		expect(of(scene, "event", "rect")).toHaveLength(2);
		expect(texts(scene, "event")).toEqual([]);
	});
});
