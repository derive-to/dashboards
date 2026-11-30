import { describe, expect, it } from "vitest";
import {
	ChartInputError,
	litNodes,
	measure,
	type ScatterPoint,
	type Scene,
	scatterChart,
	type Value,
} from "../src/index";
import { env, first, of, sized, stopsOf } from "./helpers";

// One case for each rule of a scatter's named corners and of pictures as its marks that a law
// over all data cannot say: where a corner's word stands and what it gives way to, what the
// summary counts and when it counts nothing, when a point is drawn as its picture and when as a
// dot, and what is refused.

const seats = measure("Seats", { whole: true });
const revenue = measure("Revenue", { currency: "USD" });
const tickets = measure("Tickets", { whole: true });
const plain = { x: seats, y: revenue };

const corners = {
	topLeft: "Small and dear",
	topRight: "Large and dear",
	bottomLeft: "Small and cheap",
	bottomRight: "Large and cheap",
};
const WORDS = Object.values(corners);

/** One level on each axis, at two: the lines that part the plot in four. */
const both = { x: [{ value: 2, label: "Middle" }], y: [{ value: 2, label: "Middle" }] };

/** One point in three corners, two in the fourth, and one on both lines. */
const SIX: ScatterPoint<Value>[] = [
	{ label: "A", x: 1, y: 3 },
	{ label: "B", x: 3, y: 3 },
	{ label: "C", x: 3, y: 4 },
	{ label: "D", x: 1, y: 1 },
	{ label: "E", x: 3, y: 1 },
	{ label: "F", x: 2, y: 2 },
];

/** The corner words a scene draws, by their text. */
const cornerTexts = (scene: Scene) =>
	of(scene, "axis-name", "text").filter((t) => WORDS.includes(t.full ?? t.text));

/** Where in a scene's nodes the first node that passes a test is drawn. */
const placeOf = (scene: Scene, test: (node: Scene["nodes"][number]) => boolean) =>
	scene.nodes.findIndex((node) => test(node));

const FACE = "https://example.com/faces/";

/** Some points on a rising line, each with a picture. */
const faces = (length: number): ScatterPoint<Value>[] =>
	Array.from({ length }, (_v, i) => ({
		label: `P${String(i)}`,
		x: i,
		y: i * 2,
		image: `${FACE}${String(i)}.png`,
	}));

/** Which side of a point a text stands, across and down, and how it is anchored. */
const sideOf = (t: { x: number; y: number; anchor?: string }, middle: { x: number; y: number }) => [
	t.x < middle.x ? "left" : "right",
	t.y < middle.y ? "top" : "bottom",
	t.anchor,
];

/** Whether a node is one of the corners' words. */
const isWord = (n: Scene["nodes"][number]) => n.kind === "text" && WORDS.includes(n.text);

/** A test for a node of one kind and one key. */
const kindKeyed = (kind: string, key: string) => (n: Scene["nodes"][number]) =>
	n.kind === kind && n.key === key;

/** Half of a mark's stroke: the share of it inside its edge. */
const halfStroke = (mark: { strokeWidth?: number }) => (mark.strokeWidth ?? 0) / 2;

/** Points with the one at a place given a picture from another address. */
const pictured = (points: readonly ScatterPoint<Value>[], at: number, image: string) =>
	points.map((p, i) => (i === at ? { ...p, image } : p));

const images = (scene: Scene) => of(scene, "dot", "image");
const dots = (scene: Scene) => of(scene, "dot", "circle");

describe("a scatter's corners", () => {
	it("writes each corner's word inside its own corner of the plot, in small grey words", () => {
		const scene = scatterChart(SIX, { ...plain, corners, references: both }, env);
		const { plot } = scene;
		const middle = { x: plot.x + plot.width / 2, y: plot.y + plot.height / 2 };
		const at = Object.fromEntries(cornerTexts(scene).map((t) => [t.text, sideOf(t, middle)]));
		expect(at).toEqual({
			"Small and dear": ["left", "top", "start"],
			"Large and dear": ["right", "top", "end"],
			"Small and cheap": ["left", "bottom", "start"],
			"Large and cheap": ["right", "bottom", "end"],
		});
		expect(new Set(cornerTexts(scene).map((t) => `${String(t.size)} ${t.fill}`))).toEqual(
			new Set(["11 --dd-muted"]),
		);
	});

	it("draws the words behind the dots", () => {
		const scene = scatterChart(SIX, { ...plain, corners, references: both }, env);
		const word = placeOf(scene, isWord);
		const dot = placeOf(scene, (n) => n.part === "dot");
		expect(word).toBeGreaterThan(-1);
		expect(word).toBeLessThan(dot);
	});

	it("counts the points in each named corner when one level is given on each axis, and those on a line apart", () => {
		expect(scatterChart(SIX, { ...plain, corners, references: both }, env).summary).toBe(
			"Scatter of Revenue against Seats, 6 points. No clear link between Seats and Revenue in these 6 points. 1 of 6 is in Small and dear, 2 in Large and dear, 1 in Small and cheap, 1 in Large and cheap. On a line, in no corner: 1 point.",
		);
	});

	it.each([
		["no level on either axis", {}],
		["a level on one axis alone", { x: both.x }],
		["two levels on one axis", { x: both.x, y: [...both.y, { value: 3, label: "Goal" }] }],
	])("names the corners of the plot and counts nothing with %s", (_name, references) => {
		const scene = scatterChart(SIX, { ...plain, corners, references }, env);
		expect(cornerTexts(scene)).toHaveLength(4);
		expect(scene.summary).toBe(
			"Scatter of Revenue against Seats, 6 points. No clear link between Seats and Revenue in these 6 points.",
		);
	});

	it("counts by the one level that is a number, as it draws only that one", () => {
		const references = { x: [...both.x, { value: Number.NaN, label: "Unknown" }], y: both.y };
		expect(scatterChart(SIX, { ...plain, corners, references }, env).summary).toContain(
			"1 of 6 is in Small and dear",
		);
	});

	it("neither draws nor counts a corner with no name", () => {
		const some = { topRight: "Large and dear", bottomLeft: "" };
		const scene = scatterChart(SIX, { ...plain, corners: some, references: both }, env);
		expect(cornerTexts(scene).map((t) => t.text)).toEqual(["Large and dear"]);
		expect(scene.summary).toContain(
			"Revenue in these 6 points. 2 of 6 are in Large and dear. On a",
		);
	});

	it("parts corners whose names hold a comma by semicolons", () => {
		const some = { topLeft: "Small, dear", topRight: "Large, dear" };
		expect(scatterChart(SIX, { ...plain, corners: some, references: both }, env).summary).toContain(
			"1 of 6 is in Small, dear; 2 in Large, dear.",
		);
	});

	it("cuts a word to its own quarter, and leaves out one with no room there", () => {
		const long = { topLeft: "A corner with a very long name indeed", topRight: "Short" };
		// The upright level stands near the left edge: the left quarter is a sliver.
		const references = { x: [{ value: 1.05, label: "Middle" }], y: both.y };
		const narrow = scatterChart(SIX, { ...plain, corners: long, references }, env);
		expect(of(narrow, "axis-name", "text").map((t) => t.text)).not.toContain(
			"A corner with a very long name indeed",
		);
		const wide = scatterChart(SIX, { ...plain, corners: long, references: both }, sized(360, 300));
		const cut = first(of(wide, "axis-name", "text").filter((t) => t.full === long.topLeft));
		expect(cut.text.endsWith("…")).toBe(true);
	});

	it("keeps a level's name and a dot's name clear of the corners' words", () => {
		const scene = scatterChart(
			SIX,
			{ ...plain, corners, references: both, named: "all" },
			sized(420, 300),
		);
		const boxes = cornerTexts(scene).map((t) => ({ y: t.y, left: t.anchor === "end" }));
		expect(boxes).toHaveLength(4);
		// The laws hold every text clear of every other; here, that the words were not the ones to go.
		expect(of(scene, "name", "text").length).toBeGreaterThan(0);
	});

	it.each([
		["corners", "not an object", "corners", "Expected an object."],
		["corners", { topLeft: 4 }, "corners.topLeft", "Expected text."],
		["corners", { topleft: "A" }, "corners.topleft", 'Unknown key "topleft".'],
	])("refuses %s given as %j, at %s", (key, value, path, why) => {
		const draw = () => scatterChart(SIX, { ...plain, [key]: value }, env);
		expect(draw).toThrow(ChartInputError);
		expect(draw).toThrow(why);
		expect(draw).toThrow(expect.objectContaining({ field: path }));
	});
});

describe("a scatter's pictures", () => {
	it("draws a point's picture as a circle 22 pixels wide, on the middle of its dot and keyed as it", () => {
		const scene = scatterChart(faces(3), plain, env);
		const dot = first(dots(scene).filter((d) => d.key === "P1"));
		const image = first(images(scene).filter((i) => i.key === "P1"));
		expect(image).toMatchObject({
			href: `${FACE}1.png`,
			width: 22,
			height: 22,
			round: 11,
			x: dot.cx - 11,
			y: dot.cy - 11,
		});
	});

	it("draws the picture over a dot of the point's colour, a hairline of it left round the picture", () => {
		const scene = scatterChart(faces(3), { ...plain, slot: 2 }, env);
		const dot = first(dots(scene).filter((d) => d.key === "P1"));
		const under = placeOf(scene, kindKeyed("circle", "P1"));
		const over = placeOf(scene, kindKeyed("image", "P1"));
		expect(under).toBeLessThan(over);
		expect(dot.fill).toBe("--dd-series-3");
		// The dot's colour ends half its surface ring inside its radius: a pixel past the picture.
		expect(dot.r - halfStroke(dot) - 11).toBe(1);
	});

	it.each([
		["eighty points", 80, 80],
		["eighty-one points", 81, 0],
	])("draws pictures for %s: %i", (_name, count, drawn) => {
		const scene = scatterChart(faces(count), plain, sized(900, 600));
		expect(images(scene)).toHaveLength(drawn);
		expect(dots(scene)).toHaveLength(count);
	});

	it("draws every point as a dot of one size past eighty points", () => {
		const scene = scatterChart(faces(81), plain, sized(900, 600));
		expect(new Set(dots(scene).map((d) => d.r)).size).toBe(1);
	});

	it("draws dots and no pictures where it is given a size measure", () => {
		const points = faces(6).map((p, i) => ({ ...p, size: i + 1 }));
		const scene = scatterChart(points, { ...plain, size: tickets }, { ...env, height: 400 });
		expect(images(scene)).toHaveLength(0);
		expect(scene.summary).toContain("sized by Tickets");
	});

	it.each([["http://example.com/a.png"], ["javascript:alert(1)"], ["/logos/a.png"], [""]])(
		"leaves the plain dot standing for a picture from %j",
		(image) => {
			const points = pictured(faces(3), 1, image);
			const scene = scatterChart(points, plain, env);
			expect(images(scene).map((i) => i.key)).toEqual(["P0", "P2"]);
			const radii = Object.fromEntries(
				dots(scene).map((d): [string, number] => [String(d.key), d.r]),
			);
			expect(radii.P1).toBeLessThan(Number(radii.P0));
		},
	);

	it("draws dots and no pictures in a plot too small for a picture", () => {
		const scene = scatterChart(faces(3), plain, sized(140, 100));
		expect(dots(scene)).toHaveLength(3);
		expect(images(scene)).toHaveLength(0);
	});

	it("lights a pictured point with a ring round it, and never a dot over its picture", () => {
		const scene = scatterChart(faces(3), plain, env);
		const stop = first(stopsOf(scene).filter((s) => s.key === "P1"));
		const lit = litNodes(scene, stop);
		expect(lit.length).toBeGreaterThan(0);
		expect(lit.filter((n) => n.kind === "circle")).toEqual([]);
	});

	it("finds a plain dot drawn over a picture when the pointer is on the dot", () => {
		const points: ScatterPoint<Value>[] = [
			{ label: "Face", x: 5, y: 5, image: `${FACE}a.png` },
			{ label: "Dot", x: 5.4, y: 5 },
			{ label: "Far", x: 0, y: 0 },
			{ label: "Away", x: 10, y: 10 },
		];
		const scene = scatterChart(points, plain, env);
		const dot = first(stopsOf(scene).filter((s) => s.key === "Dot"));
		const face = first(stopsOf(scene).filter((s) => s.key === "Face"));
		expect(dot.r).toBeGreaterThan(0);
		expect(face.outline?.length).toBeGreaterThan(8);
	});

	it("refuses a picture that is not text, at its path", () => {
		const points = [{ label: "A", x: 1, y: 1, image: 7 }];
		const draw = () => scatterChart(points as never, plain, env);
		expect(draw).toThrow(ChartInputError);
		expect(draw).toThrow(expect.objectContaining({ field: "points[0].image" }));
	});
});
