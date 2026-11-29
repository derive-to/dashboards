import type { HoverItem, HoverStop } from "@derive-to/dashboards-charts";
import type { TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CHARTS_RENDERERS } from "../src/index";
import { type Kind, openOf, type Plan, planOf, sealedProps, tileEnv } from "./answer-parts";
import * as answers from "./answers";
import { stubResizeObserver } from "./stubs";

// Law: a click on a value never opens another value's row. Over a small world (every
// hand-written answer, as a line and a bar tile, with a drill that seals one row closed), a
// click where each value is drawn (its dot on a line, the middle of its own column or segment)
// opens that value's row when it opens, and nothing when it does not, even where another value
// of the same stop opens. The pointer cursor there shows exactly when the click opens
// something. Where two values share a dot on a line, either may be meant; no two columns of a
// bar tile share a spot, so a click in a column always means that column.

/** The tile's box: every observed element is told it is this size. */
const SIZE = { width: 480, height: 240 };

// Set before the world below is drawn, when this file loads.
stubResizeObserver(SIZE.width, SIZE.height);

const CLOSED = 1;
// Not the chord and the loom yet: a ribbon's value is drawn at the middle of its run, which
// another ribbon drawn over it may cover, so a click there finds that one.
const KINDS: readonly Kind[] = ["line", "bar", "parts", "density", "scatter", "calendar", "slope", "interval"];
const TILES = CHARTS_RENDERERS;

/** A row a value opens, as the drill is asked to open it; undefined when it opens none. */
function openedBy(plan: Plan, stop: HoverStop, item: HoverItem) {
	const at = openOf(plan, stop, item);
	return at === undefined || at.row === CLOSED ? undefined : [at.row, at.entry];
}

/** The values of a stop at a value's dot: that value, and any drawn on the same spot. */
const atDot = (stop: HoverStop, item: HoverItem) =>
	stop.items.filter((other) => other.x === item.x && other.y === item.y);

type Click = {
	stop: string;
	item: string;
	opened: unknown[];
	allowed: unknown[];
	/** Whether another value of the stop opens a row. */
	beside: boolean;
	cursor: string;
	/** How many values of the stop are drawn at this value's spot, itself among them. */
	here: number;
};

/** Every click on every value's dot of one tile, with what it opened and what it may open. */
function clicksOf(answer: TileAnswer, kind: Kind): Click[] {
	const props = sealedProps(answer, kind, CLOSED);
	const plan = planOf(props, kind);
	if (plan === undefined) return [];
	const stops = plan.draw(tileEnv(SIZE)).hover?.stops ?? [];
	const Tile = TILES[kind];
	render(<Tile {...props} />);
	const chart = screen.getByRole("group");
	const clicks = stops.flatMap((stop) =>
		stop.items.map((item) => {
			const before = props.drill.opened.length;
			fireEvent.pointerMove(chart, { clientX: item.x, clientY: item.y });
			const cursor = chart.dataset.opens ?? "";
			fireEvent.click(chart, { clientX: item.x, clientY: item.y });
			const allowed = atDot(stop, item).flatMap((other) => {
				const row = openedBy(plan, stop, other);
				return row === undefined ? [] : [row];
			});
			const opened = props.drill.opened.slice(before);
			const beside = stop.items.some((other) => openedBy(plan, stop, other) !== undefined);
			const here = atDot(stop, item).length;
			return { stop: stop.key, item: item.key, opened, allowed, beside, cursor, here };
		}),
	);
	cleanup();
	return clicks;
}

const CLICKS = Object.values(answers).flatMap((answer) =>
	KINDS.flatMap((kind) => clicksOf(answer, kind).map((click) => ({ kind, ...click }))),
);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A click that opened a row its value does not stand for, or more than one. */
const wrong = (click: Click) =>
	click.opened.length > 1 || click.opened.some((row) => !click.allowed.some((ok) => same(ok, row)));

/** A click on a lone value that opens, that opened nothing. */
const missed = (click: Click) => click.allowed.length === 1 && click.opened.length === 0;

/** A click on a value that does not open, in a stop where another value does. */
const closedBeside = (click: Click) => click.allowed.length === 0 && click.beside;

/** A click whose cursor said otherwise than what it did. */
const misled = (click: Click) => (click.cursor === "true") !== (click.opened.length === 1);

describe("a click on a value", () => {
	it("never opens another value's row", () => {
		expect(CLICKS.filter((click) => closedBeside(click)).length).toBeGreaterThan(0);
		expect(CLICKS.filter((click) => wrong(click))).toEqual([]);
	});

	it("in a bar tile is told from every other value of its stop: no two columns share a spot", () => {
		const columns = CLICKS.filter((click) => click.kind === "bar");
		expect(columns.filter((click) => click.beside).length).toBeGreaterThan(5);
		expect(columns.filter((click) => click.here > 1)).toEqual([]);
	});

	it("opens its own row when it opens", () => {
		expect(CLICKS.filter((click) => click.allowed.length === 1).length).toBeGreaterThan(20);
		expect(CLICKS.filter((click) => missed(click))).toEqual([]);
	});

	it("shows the pointer cursor exactly when it opens something", () => {
		expect(CLICKS.filter((click) => misled(click))).toEqual([]);
	});
});
