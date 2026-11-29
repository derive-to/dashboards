import type { HoverStop, Scene, SceneNode } from "@derive-to/dashboards-charts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Chart } from "../src/index";

afterEach(cleanup);

// A chart whose marks cross (`Hover.isolate`) is read one stop at a time: over the picture the
// rest fades under a veil and the stop's own marks are drawn again, under a pointer, under a key
// and held alike. No kind sets it here: the scene is written by hand, two ribbons that cross.

type Outline = readonly (readonly [number, number])[];

const PLOT = { x: 10, y: 10, width: 180, height: 80 };

/** A wide ribbon running down to the right, and a thin one running up to the right across it. */
const WIDE: Outline = [
	[10, 20],
	[190, 60],
	[190, 80],
	[10, 40],
];
const THIN: Outline = [
	[10, 70],
	[190, 30],
	[190, 40],
	[10, 80],
];

const ribbon = (key: string, outline: Outline): SceneNode => ({
	kind: "path",
	part: "link",
	key,
	d: `M${outline.map(([x, y]) => `${String(x)},${String(y)}`).join("L")}Z`,
	fill: "--dd-series-1",
	opacity: 0.6,
});

const stop = (key: string, outline: Outline, y: number): HoverStop => ({
	key,
	x: 100,
	y,
	title: key,
	items: [{ key: "value", label: "Customers", value: "5", color: "--dd-series-1", x: 100, y }],
	outline,
});

/** The thin ribbon is drawn last and lies on top; the wide one's middle is the nearer to 100,52. */
const STOPS = [stop("wide", WIDE, 50), stop("thin", THIN, 55)];

const CROSSED: Scene = {
	width: 200,
	height: 100,
	plot: PLOT,
	summary: "Two ribbons that cross.",
	nodes: [ribbon("wide", WIDE), ribbon("thin", THIN)],
	hover: { snap: "nearest", stops: STOPS, isolate: true },
};
const PLAIN: Scene = { ...CROSSED, hover: { snap: "nearest", stops: STOPS } };

const crossed = () => CROSSED;
const plain = () => PLAIN;

const chart = () => screen.getByRole("group");
const tip = (container: HTMLElement) => container.querySelector(".dd-c-tip-title")?.textContent;
const layers = (container: HTMLElement) => [...container.querySelectorAll("svg.dd-c-layer")];
const veiled = (container: HTMLElement) => container.querySelectorAll("svg.dd-c-veil").length;

/** A box as an element is written with it. */
const boxOf = (mark: Element) =>
	["x", "y", "width", "height"].map((side) => mark.getAttribute(side)).join(" ");

/**
 * What each layer over the picture draws: the boxes of its veils, which of the two ribbons it
 * draws again, and the colours of the rings it draws along an outline.
 */
const drawn = (container: HTMLElement) =>
	layers(container).map((layer) => ({
		veils: [...layer.querySelectorAll("rect")].map((veil) => boxOf(veil)),
		again: ["wide", "thin"].filter((key) => layer.querySelector(`[data-key="${key}"]`) !== null),
		rings: [...layer.querySelectorAll("path[stroke]")].map((ring) => ring.getAttribute("stroke")),
	}));

/** A layer that fades the plot and draws one ribbon again over it. */
const alone = (key: string) => ({ veils: ["10 10 180 80"], again: [key], rings: [] });
/** A layer that rings a ribbon, and fades nothing. */
const RINGED = { veils: [], again: [], rings: ["var(--dd-surface)", "var(--dd-ink)"] };
const held = (key: string) => (at: HoverStop) => at.key === key;

describe("a chart that isolates", () => {
	it("fades the plot and draws the ribbon under the pointer again over it: the one on top where two cross", () => {
		const { container } = render(<Chart draw={crossed} width={200} height={100} />);
		fireEvent.pointerMove(chart(), { clientX: 100, clientY: 52 });
		expect(tip(container)).toBe("thin");
		expect(drawn(container)).toEqual([alone("thin")]);
		// It comes at once under a pointer: only a held stop's veil is brought in softly.
		expect(veiled(container)).toBe(0);
		fireEvent.pointerLeave(chart());
		expect(drawn(container)).toEqual([]);
	});

	it("draws a held stop the same way, once, with no tooltip, though it has no band", () => {
		const { container } = render(
			<Chart draw={crossed} width={200} height={100} held={held("wide")} />,
		);
		expect(drawn(container)).toEqual([alone("wide")]);
		expect(veiled(container)).toBe(1);
		expect(tip(container)).toBeUndefined();
	});

	it("reads one stop at a time: the held one gives way to the one a key lights, and comes back", () => {
		const { container } = render(
			<Chart draw={crossed} width={200} height={100} held={held("wide")} />,
		);
		fireEvent.keyDown(chart(), { key: "End" });
		expect(tip(container)).toBe("thin");
		expect(drawn(container)).toEqual([alone("thin")]);
		fireEvent.keyDown(chart(), { key: "Escape" });
		expect(drawn(container)).toEqual([alone("wide")]);
	});
});

describe("the same chart when it does not isolate", () => {
	it("rings the ribbon whose middle is nearest the pointer, and fades nothing", () => {
		const { container } = render(<Chart draw={plain} width={200} height={100} />);
		fireEvent.pointerMove(chart(), { clientX: 100, clientY: 52 });
		expect(tip(container)).toBe("wide");
		expect(drawn(container)).toEqual([RINGED]);
	});

	it("lights a held ribbon by its ring and wears no veil, as before", () => {
		const { container } = render(
			<Chart draw={plain} width={200} height={100} held={held("wide")} />,
		);
		expect(drawn(container)).toEqual([RINGED]);
		expect(veiled(container)).toBe(0);
	});
});
