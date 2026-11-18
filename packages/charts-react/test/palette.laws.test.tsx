import { type HoverItem, OTHER, PALETTE, paintsOf, type Tint } from "@derive-to/dashboards-charts";
import type { TileAnswer } from "@derive-to/dashboards-core";
import { chartColors, OTHER_KEY } from "@derive-to/dashboards-react";
import { describe, expect, it } from "vitest";
import { type Kind, planOf } from "../src/plan";
import { tileEnv, tileProps } from "./answer-parts";
import * as answers from "./answers";

// Law: a value wears one colour on every tile. The charts' `paintsOf` and the dashboards' own
// tiles (`chartColors`, with a widget's own colour over it) paint every series alike, for every
// list of whole, non-negative slots, checked on every list of a small world: up to four series
// with slots past two palettes, and up to seven (more than the palette holds) with slots from a
// few. Some series wear a widget's own colour; they keep their slot's place in both.
//
// Law: Other is the quiet grey on both tiles, over time and by category. A widget's own colours
// (`display.colors`) go by series: over time they paint the series that is Other, as they do
// on the Recharts tiles; by category the row that is Other is not a series, and stays grey.
// Checked on every hand-written answer, as a line and a bar tile, with no colours and with a
// colour for every name the answer holds.

/** Every list of the given lengths over slots from zero up to `most`. */
function listsOf(lengths: readonly number[], most: number): number[][] {
	const slots = Array.from({ length: most + 1 }, (_v, i) => i);
	const of = (length: number): number[][] =>
		length === 0 ? [[]] : of(length - 1).flatMap((list) => slots.map((slot) => [...list, slot]));
	return lengths.flatMap((length) => of(length));
}

/** A series: its slot, and whether it wears a widget's own colour. */
type Placed = { slot: number; own: boolean };

/** Each list of slots with every choice of which series wear their own colour. */
const owned = (lists: readonly number[][]): Placed[][] =>
	lists.flatMap((slots) =>
		Array.from({ length: 2 ** slots.length }, (_v, mask) =>
			slots.map((slot, i) => ({ slot, own: (mask >> i) % 2 === 1 })),
		),
	);

const plain = (lists: readonly number[][]) =>
	lists.map((slots) => slots.map((slot) => ({ slot, own: false })));

const WORLD = [
	...plain(listsOf([0, 1, 2, 3, 4], 13)),
	...plain(listsOf([5, 6, 7], 3)),
	...owned(listsOf([1, 2, 3], 13)),
	...owned(listsOf([5, 6, 7], 1)),
];

/** A widget's own colour for the i-th series. */
const ownColor = (i: number) => `#00000${String(i)}`;

/** A series' tint, as the charts' palette rule takes any toned thing: its slot, its own colour. */
const tintOf = ({ slot, own }: Placed, i: number): Tint => ({
	slot,
	...(own ? { color: ownColor(i) } : {}),
});

/** The paint each package gives a list of series, as the charts' paint token or own colour. */
const charts = (list: readonly Placed[]) => paintsOf(list.map((placed, i) => tintOf(placed, i)));
const dashboards = (list: readonly Placed[]) =>
	chartColors(
		list.map(({ slot }) => ({ slot })),
		PALETTE,
	).map((place, i) =>
		list[i]?.own === true ? ownColor(i) : `--dd-series-${String((place ?? -1) + 1)}`,
	);

/** A list the two packages paint differently. */
const differs = (list: readonly Placed[]) =>
	JSON.stringify(charts(list)) !== JSON.stringify(dashboards(list));

describe("a series' colour", () => {
	it("is the same in the charts and in the dashboards' own tiles, own colours included", () => {
		expect(WORLD.some((list) => list.some((s) => s.own))).toBe(true);
		expect(WORLD.filter((list) => differs(list)).slice(0, 1)).toEqual([]);
	});
});

/** Every name an answer holds, its columns' labels and its text cells, and Other's. */
const namesOf = (answer: TileAnswer) => [
	"Other",
	...answer.columns.map((column) => column.label),
	...answer.rows.flatMap((row) => row.flatMap((cell) => (typeof cell === "string" ? [cell] : []))),
];

/** Every value a tile draws, each marked by whether it is Other; `named` gives every name a colour. */
function paintedOf(answer: TileAnswer, kind: Kind, named: boolean) {
	const colors = Object.fromEntries(
		namesOf(answer)
			.slice(0, named ? undefined : 0)
			.map((name) => [name, "#123456"]),
	);
	const widget = { kind, title: "Tasks", queries: {}, display: { colors } };
	const plan = planOf(tileProps(answer, kind, undefined, { widget }), kind);
	const scene = plan?.draw(tileEnv({ width: 480, height: 240 }));
	const isOther = (point: number | undefined) => point !== undefined && plan?.drawn.isOther(point);
	return (scene?.hover?.stops ?? []).flatMap((stop) =>
		stop.items.map((item: HoverItem) => ({
			over: answer.time === undefined ? "category" : "time",
			other: item.key === OTHER_KEY || isOther(plan?.pointOf(stop)) === true,
			color: item.color,
		})),
	);
}

/** Every Other a tile draws over the hand-written answers, as a line and a bar tile. */
const othersOf = (named: boolean) =>
	Object.values(answers)
		.flatMap((answer) =>
			(["line", "bar"] as const).flatMap((kind) => paintedOf(answer, kind, named)),
		)
		.filter((painted) => painted.other);

describe("Other", () => {
	it("is grey on both tiles, over time and by category, when the widget gives no colours", () => {
		const others = othersOf(false);
		expect(new Set(others.map((painted) => painted.over))).toEqual(new Set(["time", "category"]));
		expect(others.filter((painted) => painted.color !== OTHER)).toEqual([]);
	});

	it("wears the widget's own colour over time, where it is a series, and stays grey by category, where it is a row", () => {
		const others = othersOf(true);
		const worn = (over: string) => [
			...new Set(others.filter((painted) => painted.over === over).map((painted) => painted.color)),
		];
		expect(worn("time")).toEqual(["#123456"]);
		expect(worn("category")).toEqual([OTHER]);
	});
});
