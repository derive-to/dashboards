import { describe, expect, it } from "vitest";
import {
	type Box,
	type Fill,
	type Hover,
	type HoverStop,
	heldNodes,
	INK,
	litNodes,
	nearestStop,
	renderNodes,
	type Scene,
	type SceneNode,
	SURFACE,
	type TextNode,
} from "../src/index";
import { first } from "./helpers";

// A chart whose marks cross (`Hover.isolate`) is read one stop at a time: the rest fades back
// under a veil over the whole plot and the stop's own marks are drawn again over it. No kind
// sets it in these cases: the scene is written by hand, two pieces on the left sending a ribbon
// each to one piece on the right, the ribbons crossing in the middle.

type Outline = readonly (readonly [number, number])[];

const PLOT: Box = { x: 20, y: 10, width: 160, height: 100 };

/** A wide ribbon running down to the right, and a thin one running up to the right across it. */
const WIDE: Outline = [
	[24, 20],
	[176, 80],
	[176, 100],
	[24, 40],
];
const THIN: Outline = [
	[24, 90],
	[176, 30],
	[176, 40],
	[24, 100],
];

const pathOf = (outline: Outline) =>
	`${outline.map(([x, y], i) => `${i === 0 ? "M" : "L"}${String(x)},${String(y)}`).join("")}Z`;

const ribbon = (key: string, outline: Outline, fill: Fill): SceneNode => ({
	kind: "path",
	part: "link",
	key,
	d: pathOf(outline),
	fill,
	opacity: 0.6,
});

const name = (key: string, text: string, y: number): TextNode => ({
	kind: "text",
	part: "name",
	key,
	x: 16,
	y,
	text,
	size: 11,
	fill: INK,
	anchor: "end",
});

const piece = (key: string, box: Box, slot: number): SceneNode => ({
	kind: "rect",
	part: "bar",
	key,
	...box,
	fill: `--dd-series-${String(slot)}`,
});

const BARS = {
	a: { x: 20, y: 20, width: 4, height: 20 },
	b: { x: 20, y: 90, width: 4, height: 10 },
	c: { x: 176, y: 30, width: 4, height: 70 },
};

const NAMES = [name("a", "Starter", 30), name("b", "Team", 95)];
const PIECES = [piece("a", BARS.a, 1), piece("b", BARS.b, 2), piece("c", BARS.c, 3)];
/** The thin ribbon runs from one colour to another, as a loom's does; both are cut to the plot. */
const RIBBONS: SceneNode = {
	kind: "group",
	part: "series",
	clip: PLOT,
	children: [
		ribbon("a>c", WIDE, "--dd-series-1"),
		ribbon("b>c", THIN, {
			blend: ["--dd-series-2", "--dd-series-3"],
			from: [24, 95],
			to: [176, 35],
		}),
	],
};

const item = (value: string) => ({
	key: "value",
	label: "Customers",
	value,
	color: "--dd-series-1",
	x: 0,
	y: 0,
});

/** A piece's stop: found on its bar, and read with the ribbons that leave or reach it. */
const pieceStop = (key: keyof typeof BARS, alone: readonly string[]): HoverStop => ({
	key,
	x: BARS[key].x + 2,
	y: BARS[key].y + BARS[key].height / 2,
	title: key,
	items: [item("10")],
	band: BARS[key],
	mark: BARS[key],
	alone,
});

/** A ribbon's stop: found inside its outline, and read with the two pieces it joins. */
const ribbonStop = (key: string, outline: Outline, y: number): HoverStop => ({
	key,
	x: 100,
	y,
	title: key,
	items: [item("5")],
	outline,
	alone: key.split(">"),
});

/** The pieces first, then the ribbons, the thin one last: it is drawn last, and lies on top. */
const STOPS = [
	pieceStop("a", ["a>c"]),
	pieceStop("b", ["b>c"]),
	pieceStop("c", ["a>c", "b>c"]),
	ribbonStop("a>c", WIDE, 60),
	ribbonStop("b>c", THIN, 65),
];

const scene = (hover: Hover): Scene => ({
	width: 200,
	height: 120,
	plot: PLOT,
	summary: "Two plans sending customers to a third.",
	nodes: [...NAMES, ...PIECES, RIBBONS],
	hover,
});

const ALONE = scene({ snap: "nearest", stops: STOPS, isolate: true });
const PLAIN = scene({ snap: "nearest", stops: STOPS });

const stopOf = (key: string) => first(STOPS.filter((stop) => stop.key === key));

/** The ribbons' group as it is drawn again: cut to the same box, holding only some of them. */
const ribbonsOf = (...keys: string[]): SceneNode =>
	RIBBONS.kind === "group"
		? { ...RIBBONS, children: RIBBONS.children.filter((node) => keys.includes(node.key ?? "")) }
		: RIBBONS;

/** The id some SVG text defines for its first element of a tag. */
const idOf = (svg: string, tag: string) =>
	new RegExp(`<${tag} id="([^"]+)"`, "u").exec(svg)?.[1] ?? "none defined";

/** The nodes of some that carry one of some keys, in order. */
const keyed = (nodes: readonly SceneNode[], ...keys: string[]) =>
	nodes.filter((node) => keys.includes(node.key ?? ""));

describe("a lit stop of a chart that isolates", () => {
	it("is a veil of the surface over the whole plot, with no hole in it, under everything else it draws", () => {
		const [veil, ...over] = litNodes(ALONE, stopOf("b>c"));
		expect(veil).toMatchObject({ kind: "rect", part: "guide", ...PLOT, fill: SURFACE });
		expect(veil?.opacity).toBeGreaterThan(0);
		expect(veil?.opacity).toBeLessThan(1);
		expect(over.filter((node) => node.part === "guide")).toEqual([]);
	});

	it("draws again, over the veil, the marks keyed by the stop and by the keys it names, in the scene's order", () => {
		// The names lie outside the plot, where the veil does not reach: they are not drawn again.
		expect(litNodes(ALONE, stopOf("b>c")).slice(1)).toEqual([
			...keyed(PIECES, "b", "c"),
			ribbonsOf("b>c"),
		]);
		// A piece is read with every ribbon that leaves or reaches it.
		expect(litNodes(ALONE, stopOf("c")).slice(1)).toEqual([
			...keyed(PIECES, "c"),
			ribbonsOf("a>c", "b>c"),
		]);
	});

	it("leaves out a name wholly outside the veil, which is at full strength there already, and draws one inside it again", () => {
		const inside: TextNode = { ...name("b", "Team", 60), x: 100, anchor: "middle" };
		const left = name("b", "Team", 95);
		const right: TextNode = { ...left, x: 184, anchor: "start" };
		const above: TextNode = { ...inside, y: 4, baseline: "alphabetic" };
		const below: TextNode = { ...inside, y: 112, baseline: "hanging" };
		// Across the veil's edge: part of it is under the veil, so it is drawn again whole.
		const across: TextNode = { ...left, x: 30 };
		const named = { ...ALONE, nodes: [left, right, above, below, across, inside, ...PIECES] };
		expect(litNodes(named, stopOf("b")).slice(1)).toEqual([across, inside, ...keyed(PIECES, "b")]);
		// Inside a group drawn again, too: the group keeps the rest.
		const group: SceneNode = { kind: "group", key: "b", children: [left, inside] };
		const grouped = { ...ALONE, nodes: [group] };
		expect(litNodes(grouped, stopOf("b")).slice(1)).toEqual([{ ...group, children: [inside] }]);
	});

	it("draws the marks keyed by the stop alone, where it names no others", () => {
		const bare: HoverStop = { key: "a>c", x: 100, y: 60, title: "a>c", items: [], outline: WIDE };
		expect(litNodes(ALONE, bare).slice(1)).toEqual([ribbonsOf("a>c")]);
	});

	it("takes a group keyed by the stop whole, though nothing in it is keyed", () => {
		const whole: SceneNode = {
			kind: "group",
			part: "series",
			key: "a>c",
			children: [{ kind: "path", d: pathOf(WIDE), fill: "--dd-series-1" }],
		};
		const grouped = { ...ALONE, nodes: [...PIECES, whole] };
		expect(litNodes(grouped, stopOf("a>c")).slice(1)).toEqual([...keyed(PIECES, "a", "c"), whole]);
	});

	it("lays its veil over the stop's own plot, where the stop names one", () => {
		const own = { x: 30, y: 20, width: 60, height: 40 };
		const [veil] = litNodes(ALONE, { ...stopOf("a>c"), plot: own });
		expect(veil).toMatchObject({ kind: "rect", ...own });
	});

	it("draws the veil alone for a stop no mark is keyed by, and for a scene handed over without its marks", () => {
		const stray = { ...stopOf("a>c"), key: "no such mark", alone: [] };
		expect(litNodes(ALONE, stray)).toHaveLength(1);
		const { nodes: _marks, ...bare } = ALONE;
		expect(litNodes(bare, stopOf("a>c"))).toHaveLength(1);
	});

	it("is written with the blends and the clip boxes its marks refer to, by ids of its own", () => {
		const svg = renderNodes(litNodes(ALONE, stopOf("b>c")));
		const [gradient, clip] = [idOf(svg, "linearGradient"), idOf(svg, "clipPath")];
		expect(svg).toContain(`fill="url(#${gradient})"`);
		expect(svg).toContain(`clip-path="url(#${clip})"`);
		expect(renderNodes(ALONE.nodes)).not.toContain(`id="${gradient}"`);
	});
});

describe("a held stop of a chart that isolates", () => {
	it.each(STOPS.map((stop) => [stop.key, stop] as const))(
		"is drawn as the stop under a pointer is, though it has no band: %s",
		(_key, stop) => {
			expect(heldNodes(ALONE, stop)).toEqual(litNodes(ALONE, stop));
			expect(heldNodes(ALONE, stop, stop.items)).toEqual(litNodes(ALONE, stop));
			expect(heldNodes(ALONE, stop).length).toBeGreaterThan(1);
		},
	);
});

/** A node's stroke: none for a text. */
const strokeOf = (node: SceneNode) => ("stroke" in node ? node.stroke : undefined);

describe("a chart that does not isolate", () => {
	it("lights a ribbon by a ring along it and a piece by a ring round it, as before", () => {
		expect(litNodes(PLAIN, stopOf("a>c")).map((node) => [node.kind, strokeOf(node)])).toEqual([
			["path", SURFACE],
			["path", INK],
		]);
		expect(litNodes(PLAIN, stopOf("a")).map((node) => [node.kind, strokeOf(node)])).toEqual([
			["rect", INK],
		]);
	});

	it("fades nothing for a held stop with no band, and leaves a held band clear, as before", () => {
		expect(heldNodes(PLAIN, stopOf("a>c"))).toEqual([]);
		expect(heldNodes(PLAIN, stopOf("a"))).toMatchObject([{ kind: "path", fill: SURFACE }]);
	});
});

/** The key of the stop a pointer finds. */
const found = (hover: Hover | undefined, x: number, y: number) =>
	hover === undefined ? undefined : nearestStop(hover, x, y)?.key;

describe("a pointer where ribbons cross", () => {
	// Both ribbons hold 100,62, and the wide one's middle is the nearer.
	it("finds the ribbon drawn last in a chart that isolates: it lies on top", () => {
		expect(found(ALONE.hover, 100, 62)).toBe("b>c");
	});

	it("finds the ribbon whose middle is nearest in a chart that does not, as before", () => {
		expect(found(PLAIN.hover, 100, 62)).toBe("a>c");
	});

	it.each([
		["the only ribbon that holds it, first or last", 100, 52, "a>c"],
		["a piece on its bar, before any ribbon that runs under it", 22, 30, "a"],
		["the nearest stop, where nothing holds it", 100, 14, "a>c"],
	])("finds %s, whether or not the chart isolates", (_case, x, y, key) => {
		expect(found(ALONE.hover, x, y)).toBe(key);
		expect(found(PLAIN.hover, x, y)).toBe(key);
	});
});
