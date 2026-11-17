import { describe, expect, it } from "vitest";
import { type Env, measure, type Scene, type SceneNode, tableMeasure } from "../src/index";
import { funnelChart } from "../src/kinds/funnel";
import { waterfallChart } from "../src/kinds/waterfall";

// One case for each rule a funnel or a waterfall keeps that a law over all data cannot say:
// which step is marked as the leak and how, what a step with no value shows, how a change is
// signed and coloured, and what the words say when the totals and the changes disagree.

const env: Env = { width: 640, height: 320, measure: tableMeasure, locale: "en-US" };
const people = measure("People", { whole: true });
const usd = measure("MRR", { currency: "USD" });
const backlog = measure("Open tickets", { whole: true, better: "down" });

/** Every node of a scene with a part name. */
const parts = (scene: Scene, part: string): SceneNode[] =>
	scene.nodes.filter((n) => n.part === part);
const texts = (scene: Scene, part: string) =>
	parts(scene, part).flatMap((n) => (n.kind === "text" ? [n.text] : []));
const rects = (scene: Scene, part: string) =>
	parts(scene, part).flatMap((n) => (n.kind === "rect" ? [n] : []));

/** Each number as a share of the first, to a thousandth. */
const against = (list: readonly number[], first = list[0] ?? 1) =>
	list.map((n) => Math.round((n / first) * 1000) / 1000);
/** The bars of a waterfall from top to bottom, totals and changes alike. */
const rows = (scene: Scene) =>
	[...rects(scene, "total"), ...rects(scene, "change")].toSorted((a, b) => a.y - b.y);
/** Where each bar's two ends are, in units of the first bar's value. */
const ends = (scene: Scene, first: number) => {
	const all = rows(scene);
	const zero = all[0]?.x ?? 0;
	const unit = (all[0]?.width ?? 1) / first;
	return all.map((r) =>
		[(r.x - zero) / unit, (r.x + r.width - zero) / unit].map((n) => Math.round(n)),
	);
};

const SIGNUPS = [
	{ label: "Visited pricing", value: 1000 },
	{ label: "Started trial", value: 500 },
	{ label: "Added a teammate", value: 100 },
	{ label: "Paid", value: 80 },
];

const GAPPED = [
	{ label: "Visited pricing", value: 1000 },
	{ label: "Started trial", value: null },
	...SIGNUPS.slice(2),
];

const MRR = [
	{ label: "Start", value: 100_000, kind: "total" as const },
	{ label: "New", value: 20_000 },
	{ label: "Churned", value: -5000 },
	{ label: "End", value: 115_000, kind: "total" as const },
];

describe("a funnel", () => {
	const scene = funnelChart(SIGNUPS, { measure: people }, env);

	it("starts every bar at one edge, each as long as its value against the first", () => {
		const widths = rects(scene, "bar").map((r) => r.width);
		expect(new Set(rects(scene, "bar").map((r) => r.x)).size).toBe(1);
		expect(against(widths)).toEqual([1, 0.5, 0.1, 0.08]);
		// The pale bar behind each step is the step before it.
		const lost = rects(scene, "lost").map((r) => r.width);
		expect(against(lost, widths[0])).toEqual([1, 0.5, 0.1]);
	});

	it("marks the step that keeps the smallest share, in colour, in weight and in words", () => {
		const [leak] = parts(scene, "leak");
		expect(leak).toMatchObject({
			text: "↓ 20% continue · largest drop",
			fill: "--dd-danger",
			weight: 600,
		});
		expect(texts(scene, "step")).toEqual(["↓ 50% continue", "↓ 80% continue"]);
		expect(scene.summary).toContain(
			"The largest drop is from Started trial to Added a teammate: 20% continue.",
		);
		expect(scene.summary).toContain("8% of Visited pricing reached Paid.");
	});

	it("reads each value against the first step and the one before, in its tooltip", () => {
		const items = scene.hover?.stops.map((s) => s.items[0]?.aside);
		expect(items).toEqual([
			undefined,
			"50% of the first step, 50% of the step before",
			"10% of the first step, 20% of the step before",
			"8% of the first step, 80% of the step before",
		]);
	});

	it("shows a step with no value by its name alone, and works out nothing across it", () => {
		const gap = funnelChart(GAPPED, { measure: people }, env);
		expect(texts(gap, "name")).toHaveLength(4);
		expect(rects(gap, "bar")).toHaveLength(3);
		// Only the rate from teammate to paid is known: one rate is not enough to name a leak.
		expect(texts(gap, "step")).toEqual(["↓ 80% continue"]);
		expect(parts(gap, "leak")).toEqual([]);
		expect(gap.hover?.stops[1]?.items).toEqual([]);
	});

	it("says overall conversion is not known when the last step has no value", () => {
		const open = funnelChart(
			[...SIGNUPS, { label: "Renewed", value: null }],
			{ measure: people },
			env,
		);
		expect(open.summary).toContain("overall conversion is not known");
	});

	it("leaves the share out when it does not fit, and keeps the value", () => {
		const narrow = funnelChart(
			[
				{ label: "A", value: 1000 },
				{ label: "B", value: 990 },
			],
			{ measure: people },
			{ ...env, width: 240 },
		);
		expect(texts(narrow, "value")).toEqual(["1,000", "990"]);
		expect(texts(narrow, "share")).toEqual([]);
	});
});

describe("a waterfall", () => {
	const scene = waterfallChart(MRR, { measure: usd }, env);

	it("floats each change between the running totals, and stands each total on zero", () => {
		expect(ends(scene, 100_000)).toEqual([
			[0, 100_000],
			[100_000, 120_000],
			[115_000, 120_000],
			[0, 115_000],
		]);
	});

	it("writes a change with its sign, using a true minus", () => {
		expect(texts(scene, "value")).toEqual(["$100,000", "+$20,000", "−$5,000", "$115,000"]);
		expect(scene.hover?.stops[2]?.items[0]?.aside).toBe("running total $115,000");
	});

	it("colours a change by whether it moves the measure the good way", () => {
		expect(rects(scene, "change").map((r) => r.fill)).toEqual(["--dd-good", "--dd-danger"]);
		const tickets = waterfallChart(
			[
				{ label: "Open", value: 100, kind: "total" },
				{ label: "Opened", value: 40 },
				{ label: "Resolved", value: -60 },
			],
			{ measure: backlog },
			env,
		);
		expect(rects(tickets, "change").map((r) => r.fill)).toEqual(["--dd-danger", "--dd-good"]);
	});

	it("says what each end is, the net change and the largest change each way", () => {
		expect(scene.summary).toBe(
			"Waterfall of MRR, 4 steps. From Start $100,000 to End $115,000, a net change of +$15,000. Largest rise: New, +$20,000. Largest fall: Churned, −$5,000.",
		);
	});

	it("draws a total that disagrees with the changes as given, and says what the changes add up to", () => {
		const off = waterfallChart(
			[...MRR.slice(0, 3), { label: "End", value: 118_000, kind: "total" }],
			{ measure: usd },
			env,
		);
		expect(ends(off, 100_000).at(-1)).toEqual([0, 118_000]);
		expect(off.summary).toContain(
			"a net change of +$18,000. The changes shown add up to +$15,000.",
		);
	});
});
