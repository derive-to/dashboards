import { describe, expect, it } from "vitest";
import { runsOf } from "../laws/scene-data";
import {
	type ChartInputError,
	type ChordData,
	chordChart,
	measure,
	pairKey,
	type Scene,
} from "../src/index";
import { env, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a chord that a law over all data cannot say: its words, what a name
// and a tooltip say, which colour a piece and a ribbon wear, where a ribbon's ends lie, what is
// drawn when there is no room or nothing to draw, how the smallest fold, and each input refused.

const customers = measure("Customers", { whole: true });

/** The five plans, in the order the host lists them. */
const NODES = [
	{ key: "free", label: "Free" },
	{ key: "starter", label: "Starter" },
	{ key: "team", label: "Team" },
	{ key: "business", label: "Business" },
	{ key: "enterprise", label: "Enterprise" },
];

/** Customers moving among five plans in a quarter, and those that stayed on theirs. */
const PLANS: ChordData = {
	links: [
		{ from: "free", to: "starter", value: 270 },
		{ from: "starter", to: "team", value: 310 },
		{ from: "starter", to: "free", value: 120 },
		{ from: "team", to: "starter", value: 30 },
		{ from: "team", to: "business", value: 130 },
		{ from: "business", to: "team", value: 90 },
		{ from: "free", to: "team", value: 80 },
		{ from: "business", to: "enterprise", value: 70 },
		{ from: "enterprise", to: "business", value: 30 },
		{ from: "team", to: "free", value: 50 },
		{ from: "free", to: "free", value: 4100 },
		{ from: "starter", to: "starter", value: 2300 },
		{ from: "team", to: "team", value: 1400 },
		{ from: "business", to: "business", value: 480 },
		{ from: "enterprise", to: "enterprise", value: 130 },
	],
	nodes: NODES,
};

/** Eight teams, each handing one to the next round a loop: two more than the palette has places. */
const LOOP: ChordData = {
	links: Array.from({ length: 8 }, (_v, i) => ({
		from: `t${String(i)}`,
		to: `t${String((i + 1) % 8)}`,
		value: 80 - i * 5,
	})),
};

const drawn = (data: ChordData, room = env) => chordChart(data, { measure: customers }, room);

/** The ribbons' fills, in the order they are drawn, by key. */
const ribbons = (scene: Scene) =>
	of(scene, "link", "path").map((path) => [path.key, path.fill, path.opacity]);

/** How far a point is from a centre. */
const far = (p: { x: number; y: number }, [cx, cy]: readonly [number, number]) =>
	Math.hypot(p.x - cx, p.y - cy);

/** The middle of a scene's ring: where every ribbon's stop stands. */
function centreOf(scene: Scene): [number, number] {
	const stop = stopsOf(scene).find((one) => one.title === "Starter to Team");
	return [stop?.x ?? 0, stop?.y ?? 0];
}

/** How far each point a path passes through is from a centre; none for no path. */
const radiiOf = (path: { d: string } | undefined, centre: readonly [number, number]) =>
	(runsOf(path?.d ?? "")[0]?.vertices ?? []).map((v) => far(v, centre));

/** The names of the links a piece's stop lists after its two totals. */
const linksOf = (stop: { items: readonly { label: string }[] } | undefined) =>
	(stop?.items ?? []).slice(2).map((item) => item.label);

/** Every point a path names, its curves' control points too: a curve lies inside them. */
const everyOf = (d: string) => runsOf(d)[0]?.every ?? [];

/** Whether a point is inside a box, to half a pixel. */
const within = (
	p: { x: number; y: number },
	box: { x: number; y: number; width: number; height: number },
) =>
	p.x >= box.x - 0.5 &&
	p.x <= box.x + box.width + 0.5 &&
	p.y >= box.y - 0.5 &&
	p.y <= box.y + box.height + 0.5;

/** How many things an Other's name says it holds: "Other (12)" holds 12. */
const heldIn = (name: string | undefined) => Number(/\d+/u.exec(name ?? "")?.[0]);

/** The height a chart asks for, or none. */
const askedOf = (scene: Scene) => scene.natural ?? 0;

/** Vitest types its asymmetric matcher as any; toThrow reads the error's name and field. */
const invalid = (field: string): Pick<ChartInputError, "field" | "name"> =>
	expect.objectContaining({ name: "ChartInputError", field }) as Pick<
		ChartInputError,
		"field" | "name"
	>;

describe("a chord", () => {
	const scene = drawn(PLANS);

	it("says how much moved, the largest link, who gained most, and how much stayed, which it does not draw", () => {
		expect(scene.summary).toBe(
			"Chord chart of Customers, 5 nodes, 15 paths. 1,180 moved. Most: Starter to Team, 310. Team gained most: 270 more in than out. 8,410 stayed where they were, not drawn.",
		);
	});

	it("draws a ribbon for each direction between two things, and none from a thing to itself", () => {
		expect(of(scene, "link", "path").map((path) => path.key)).toHaveLength(10);
		expect(of(scene, "link", "path").some((path) => path.key === pairKey("team", "team"))).toBe(
			false,
		);
	});

	it("draws the largest ribbon first, each solid in its sender's colour at two thirds strength", () => {
		const [first, second] = ribbons(scene);
		expect(first).toEqual([pairKey("starter", "team"), "--dd-series-1", 2 / 3]);
		expect(second).toEqual([pairKey("free", "starter"), "--dd-series-3", 2 / 3]);
		expect(ribbons(scene).at(-1)?.[0]).toBe(pairKey("team", "starter"));
	});

	it("draws a hairline of the surface round each ribbon, under its fill", () => {
		const edges = of(scene, "edge", "path");
		expect(edges.map((path) => [path.key, path.stroke, path.fill])).toEqual(
			of(scene, "link", "path").map((path) => [path.key, "--dd-surface", undefined]),
		);
		const order = scene.nodes.map((node) => `${String(node.part)} ${String(node.key)}`);
		const key = pairKey("starter", "team");
		expect(order.indexOf(`edge ${key}`)).toBe(order.indexOf(`link ${key}`) - 1);
	});

	it("gives the palette's places to the largest things, by all each sends and receives", () => {
		expect(of(scene, "bar", "path").map((path) => [path.key, path.fill])).toEqual([
			["free", "--dd-series-3"],
			["starter", "--dd-series-1"],
			["team", "--dd-series-2"],
			["business", "--dd-series-4"],
			["enterprise", "--dd-series-5"],
		]);
	});

	it("leaves the things past the palette's six grey, each still a piece and a name of its own", () => {
		const loop = drawn(LOOP);
		const fills = of(loop, "bar", "path").map((path) => path.fill);
		expect(fills).toHaveLength(8);
		expect(fills.slice(6)).toEqual(["--dd-other", "--dd-other"]);
		expect(new Set(fills.slice(0, 6)).size).toBe(6);
		expect(of(loop, "name", "text")).toHaveLength(8);
	});

	it("touches the ring where a ribbon leaves and stops four pixels short of it where it arrives", () => {
		const centre = centreOf(scene);
		const [ribbon] = of(scene, "link", "path");
		const [piece] = of(scene, "bar", "path");
		const inner = Math.min(...radiiOf(piece, centre));
		// Every point a ribbon's path passes through is a corner on one of its two ends.
		const radii = radiiOf(ribbon, centre);
		expect(Math.max(...radii)).toBeCloseTo(inner, 0);
		expect(Math.min(...radii)).toBeCloseTo(inner - 4, 0);
	});

	it("sets each name level beside the ring, on the side its piece is on, with a hairline to its piece", () => {
		const names = of(scene, "name", "text");
		expect(names.map((name) => [name.key, name.anchor])).toEqual([
			["free", "start"],
			["starter", "start"],
			["team", "end"],
			["business", "end"],
			["enterprise", "end"],
		]);
		expect(of(scene, "leader", "path").map((path) => [path.key, path.stroke])).toEqual(
			names.map((name) => [name.key, "--dd-muted"]),
		);
	});

	it("writes under every name, in grey, what it sent and received", () => {
		expect(texts(scene, "value")).toEqual([
			"350 out · 170 in",
			"430 out · 300 in",
			"210 out · 480 in",
			"160 out · 160 in",
			"30 out · 70 in",
		]);
		expect(of(scene, "value", "text").every((text) => text.fill === "--dd-muted")).toBe(true);
	});

	it("writes no amounts at all where they do not all fit, and keeps the names", () => {
		const small = drawn(PLANS, sized(320, 240));
		expect(texts(small, "value")).toEqual([]);
		expect(texts(small, "name")).toEqual(["Free", "Starter", "Team", "Business", "Enterprise"]);
	});

	it("is read one thing at a time, its table from by to with what stayed in it", () => {
		const hover = scene.hover;
		expect(hover?.isolate).toBe(true);
		const rows = hover?.matrix?.rows.map((row) => row.label);
		expect(rows).toEqual(["Free", "Starter", "Team", "Business", "Enterprise"]);
		expect(hover?.matrix?.columns.map((column) => column.label)).toEqual(rows);
		expect(hover?.matrix?.cell?.(2, 2)).toBe("1,400");
	});

	it("gives a piece a stop that says all it sent and received and each link at it, and stands with its ribbons", () => {
		const team = stopsOf(scene).find((stop) => stop.key === "team");
		expect(team?.title).toBe("Team");
		expect(team?.items.slice(0, 2).map((item) => [item.label, item.value])).toEqual([
			["Sent", "210"],
			["Received", "480"],
		]);
		const links = linksOf(team);
		expect(links.toSorted()).toEqual(
			[
				"Business to Team",
				"Free to Team",
				"Starter to Team",
				"Team to Business",
				"Team to Free",
				"Team to Starter",
			].toSorted(),
		);
		expect(team?.alone?.[0]).toBe("team");
		expect(new Set(team?.alone?.slice(1))).toEqual(new Set(team?.items.slice(2).map((i) => i.key)));
	});

	it("gives a ribbon a stop that names its link and its value, stands with its two pieces, and holds its outline", () => {
		const stop = stopsOf(scene).find((one) => one.key === pairKey("starter", "team"));
		expect(stop).toMatchObject({
			title: "Starter to Team",
			cell: [1, 2],
			alone: [pairKey("starter", "team"), "starter", "team"],
			items: [{ key: "value", label: "Customers", value: "310", color: "--dd-series-1" }],
		});
		expect(stop?.outline?.length).toBeGreaterThan(10);
	});

	it("lists the pieces' stops round the ring, then the ribbons' in the order they are drawn", () => {
		const keys = stopsOf(scene).map((stop) => stop.key);
		expect(keys.slice(0, 5)).toEqual(["free", "starter", "team", "business", "enterprise"]);
		expect(keys.slice(5)).toEqual(of(scene, "link", "path").map((path) => path.key));
	});

	it("keeps every mark of the ring and every name inside its plot", () => {
		const names = of(scene, "name", "text").map((name) => ({ x: name.x, y: name.y }));
		const points = [...of(scene, "bar", "path"), ...of(scene, "link", "path")].flatMap((path) =>
			everyOf(path.d),
		);
		expect([...names, ...points].filter((p) => !within(p, scene.plot))).toEqual([]);
	});

	it("stands its pieces in the order the host lists its things, from twelve o'clock clockwise", () => {
		const turned = drawn({ ...PLANS, nodes: NODES.toReversed() });
		expect(of(turned, "bar", "path").map((path) => path.key)).toEqual([
			"enterprise",
			"business",
			"team",
			"starter",
			"free",
		]);
	});

	it("keeps a colour or a palette place a thing brings", () => {
		const nodes = [
			{ key: "free", label: "Free", slot: 5 },
			{ key: "team", label: "Team", color: "#123456" },
		];
		const toned = drawn({ links: PLANS.links, nodes });
		const fill = (key: string) => of(toned, "bar", "path").find((path) => path.key === key)?.fill;
		expect([fill("free"), fill("team")]).toEqual(["--dd-series-6", "#123456"]);
	});

	it("names in its words each link it does not draw, and why", () => {
		const hostile = drawn({
			links: [
				...PLANS.links.slice(0, 4),
				{ from: "team", to: "business", value: null },
				{ from: "business", to: "team", value: -20 },
				{ from: "free", to: "team", value: 0 },
			],
			nodes: NODES,
		});
		expect(hostile.summary).toBe(
			"Chord chart of Customers, 3 nodes, 7 paths. At least 730 moved. Most: Starter to Team, 310. No value: Team to Business. Below zero: Business to Team, −20. Zero: Free to Team. No paths: Enterprise.",
		);
		expect(of(hostile, "link", "path")).toHaveLength(4);
	});

	it("says nothing moved when every link runs from a thing to itself", () => {
		const still = drawn({ links: PLANS.links.slice(10) });
		expect(texts(still, "more")).toEqual(["Nothing moved"]);
		expect(still.summary).toBe(
			"Chord chart of Customers, 5 paths. 8,410 stayed where they were, not drawn.",
		);
	});

	it("draws its header and a reason for a measure that does not add up", () => {
		const average = chordChart(
			PLANS,
			{ title: "Moves", measure: measure("Avg days", { additive: false }) },
			env,
		);
		expect(of(average, "link", "path")).toEqual([]);
		expect(texts(average, "more")).toEqual(["These values do not add up to a whole"]);
		expect(average.summary).toBe(
			"Chord chart of Avg days, 5 nodes, 15 paths. Its values do not add up to a whole, so no path is drawn.",
		);
	});

	it("draws its header and a reason under the least a ring is drawn at", () => {
		const tiny = drawn(PLANS, sized(160, 120));
		expect(of(tiny, "link", "path")).toEqual([]);
		expect(texts(tiny, "more")).toEqual(["Too small to draw"]);
		expect(tiny.summary).toBe(scene.summary);
	});

	it("folds its smallest things into one Other only for want of room, their links added up", () => {
		const many: ChordData = {
			links: Array.from({ length: 60 }, (_v, i) => ({
				from: `Team ${String(i + 1)}`,
				to: `Team ${String(((i + 1) % 60) + 1)}`,
				value: 600 - i * 9,
			})),
		};
		const roomy = drawn(many, sized(1200, 1400));
		expect(roomy.left).toBeUndefined();
		const tight = drawn(many, sized(420, 300));
		const names = texts(tight, "name");
		expect(names.at(-1)).toMatch(/^Other \(\d+\)$/u);
		expect(tight.left?.length).toBe(heldIn(names.at(-1)));
		expect(tight.summary).toMatch(/^Chord chart of Customers, 60 nodes, \d+ shown, 60 paths\./u);
	});

	it("asks for a height that turns on its width alone, and says so when asked only how tall", () => {
		const asked = [drawn(PLANS, sized(640, 200)), drawn(PLANS, sized(640, 900))].map(
			(one) => one.natural,
		);
		expect(asked[0]).toBeDefined();
		expect(asked[1]).toBe(asked[0]);
		const sizing = chordChart(PLANS, { measure: customers }, { ...sized(640, 200), sizing: true });
		expect(sizing.natural).toBe(asked[0]);
		expect(sizing.hover).toBeUndefined();
	});

	it("draws the same ring at the height it asks for and at any taller", () => {
		const natural = askedOf(drawn(PLANS, sized(640, 320)));
		const at = drawn(PLANS, sized(640, natural));
		const taller = drawn(PLANS, sized(640, natural + 300));
		expect(taller.plot.height).toBe(at.plot.height);
		expect(texts(at, "value")).toEqual(texts(scene, "value"));
	});

	it.each([
		["two links of one from and to", { links: [PLANS.links[0], PLANS.links[0]] }, {}, "links[1]"],
		[
			"a value that is not a number",
			{ links: [{ from: "a", to: "b", value: "many" }] },
			{},
			"links[0].value",
		],
		[
			"two things of one key",
			{ links: PLANS.links, nodes: [{ key: "a" }, { key: "a" }] },
			{},
			"nodes[1].key",
		],
		[
			"a key a link does not take",
			{ links: [{ from: "a", to: "b", value: 1, weight: 2 }] },
			{},
			"links[0].weight",
		],
		["links that are no list", { links: { from: "a" } }, {}, "links"],
		["an option it does not take", PLANS, { branches: true }, "options.branches"],
		["a palette place between two", PLANS, { slot: 1.5 }, "slot"],
		["no measure", PLANS, { measure: undefined }, "measure"],
	])("refuses %s", (_name, given, options, field) => {
		// A host calling from JavaScript can send any shape: the cast stands for that.
		const asked = { measure: customers, ...options } as never;
		expect(() => chordChart(given as never, asked, env)).toThrow(invalid(field));
	});

	it("takes a link back the way another came, and a link from a thing to itself", () => {
		const both = drawn({
			links: [
				{ from: "a", to: "b", value: 3 },
				{ from: "b", to: "a", value: 2 },
				{ from: "a", to: "a", value: 9 },
			],
		});
		expect(of(both, "link", "path").map((path) => path.key)).toEqual([
			pairKey("a", "b"),
			pairKey("b", "a"),
		]);
	});
});
