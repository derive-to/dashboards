import type { HoverItem, HoverStop, Scene } from "@derive-to/dashboards-charts";
import type { TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, formatCell } from "@derive-to/dashboards-react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { liveText, SceneTable } from "../src/Reader";
import { selectOf } from "../src/tiles";
import {
	type Kind,
	type Plan,
	planOf,
	rawNamedProps,
	rowOf,
	sealedProps,
	tileEnv,
	tileProps,
} from "./answer-parts";
import * as answers from "./answers";

// Laws over a small world: every hand-written answer, as a line and a bar tile, at a size with
// room for every row and at one too short for them all.
//
// - Drill: every value of every hover stop that opens a row opens the row it names: the row's
//   x cell, named as the dashboards name it, is the stop's title, and its cell in the value's
//   series is the value. The chart orders bars itself, so a stop finds its row by its key, and a
//   value its series by its key; a lookup by place would open the wrong row.
// - Closed rows: with a drill that seals one row closed, a value offers to open exactly when a
//   row stands behind it and that row is not the closed one.
// - Names: no title or summary says a raw instant, and neither does anything a key reads out;
//   an hour is named in the answer's zone, by a name written here by hand, not by the formatter
//   the tile names it with.
// - Time: the stops of a chart over time run in time order, whatever order the rows came in.
// - Table: the hidden table says each hover item exactly once.

afterEach(cleanup);

/**
 * The answers (`byStatus` has an empty row in the middle), and one whose rows come in an order
 * a bar tile does not keep: empty first, Other before the last.
 */
const ANSWERS: readonly TileAnswer[] = [
	...Object.values(answers),
	{
		...answers.byStatus,
		rows: [
			["blocked", null],
			["open", 4],
			[{ mark: "other" }, 20],
			["done", 9],
		],
	},
];
const KINDS: readonly Kind[] = ["line", "bar"];
const SIZES = [
	{ width: 480, height: 240 },
	{ width: 320, height: 90 },
];

type Drawn = { answer: TileAnswer; kind: Kind; plan: Plan; scene: Scene };

const WORLD: readonly Drawn[] = ANSWERS.flatMap((answer) =>
	KINDS.flatMap((kind) => {
		const plan = planOf(tileProps(answer, kind), kind);
		return plan === undefined
			? []
			: SIZES.map((size) => ({
					answer,
					kind,
					plan,
					scene: plan.draw(tileEnv(size)),
				}));
	}),
);

/**
 * The hours of this world by the instant each starts, named by hand where the answer's zone puts
 * them: Tokyo is nine hours ahead of UTC, so 15:00 UTC on Nov 9 is midnight on Nov 10 there. In
 * Los Angeles 1 AM came twice on Nov 1, so each of those two says its zone's short name.
 */
const HOURS: Readonly<Record<string, string>> = {
	"2026-11-09T15:00:00.000000Z": "Nov 10, 2026, 12:00 AM",
	"2026-11-09T16:00:00.000000Z": "Nov 10, 2026, 1:00 AM",
	"2026-11-01T07:00:00.000000Z": "Nov 1, 2026, 12:00 AM",
	"2026-11-01T08:00:00.000000Z": "Nov 1, 2026, 1:00 AM PDT",
	"2026-11-01T09:00:00.000000Z": "Nov 1, 2026, 1:00 AM PST",
	"2026-11-01T10:00:00.000000Z": "Nov 1, 2026, 2:00 AM",
};

/** A name with every space alike: a formatter may write a narrow space before "AM". */
const spaced = (name: string) => name.replaceAll(/\s/gu, " ");

/**
 * A row's x cell as the dashboards name it: any cell as a table writes it, but an hour as named
 * by hand in the answer's zone (an hour not named here names nothing). That case is here because
 * the chart names an hour in the answer's zone where the dashboards' other tiles (`formatCell`)
 * still write the instant as sent; how those tiles name an hour is theirs to change. Every answer
 * of this world puts its x axis first.
 */
function nameOf(answer: TileAnswer, row: number) {
	const [x] = answer.columns;
	const cell = answer.rows[row]?.[0] ?? null;
	const title = formatCell(cell, x, tileProps(answer, "line"));
	if (x?.grain === "week") return ENGLISH.drillWeekOf(title);
	return x?.grain === "hour" && typeof cell === "string" ? HOURS[cell] : title;
}

/** What a value of a stop says against the row it opens; undefined when they agree. */
function mismatch(at: Drawn, stop: HoverStop, item: HoverItem) {
	const opened = rowOf(at.plan, stop, item);
	const { answer } = at;
	const cell = (row: number, column: number) => answer.rows[row]?.[column] ?? null;
	const read =
		opened === undefined
			? undefined
			: {
					title: nameOf(answer, opened.row),
					value: formatCell(
						cell(opened.row, answer.columns.indexOf(opened.series.column)),
						opened.series.column,
						tileProps(answer, at.kind),
					),
				};
	const said = { title: spaced(stop.title), value: item.value };
	return JSON.stringify(read) === JSON.stringify(said)
		? undefined
		: { kind: at.kind, stop: stop.key, item: item.key, read, said };
}

/** Every value of every scene whose values open rows, that opens a row other than the one it names. */
const wrongRows = () =>
	WORLD.filter((at) => at.plan.seriesOf !== undefined).flatMap((at) =>
		(at.scene.hover?.stops ?? []).flatMap((stop) =>
			stop.items.flatMap((item) => mismatch(at, stop, item) ?? []),
		),
	);

/** The row every answer's drill seals closed. */
const CLOSED = 1;

/** Each value whose offer to open disagrees with whether its row opens, under a sealed drill. */
function wrongOffers(at: Drawn) {
	const { selectable } = selectOf(sealedProps(at.answer, at.kind, CLOSED), at.plan);
	return (at.scene.hover?.stops ?? []).flatMap((stop) =>
		stop.items.flatMap((item) => {
			const row = rowOf(at.plan, stop, item)?.row;
			const opens = row !== undefined && row !== CLOSED;
			return (selectable?.(stop, item) ?? false) === opens
				? []
				: [{ stop: stop.key, item: item.key, row }];
		}),
	);
}

/** How many values of the world stand on the closed row. */
const onClosed = () =>
	WORLD.flatMap((at) =>
		(at.scene.hover?.stops ?? []).flatMap((stop) =>
			stop.items.filter((item) => rowOf(at.plan, stop, item)?.row === CLOSED),
		),
	).length;

/** A raw instant, as a server sends one. */
const INSTANT = /\d{4}-\d{2}-\d{2}T\d{2}:/u;

/** Every title and summary of the world that says a raw instant. */
const rawNames = () =>
	WORLD.flatMap((at) => [
		at.scene.summary,
		...(at.scene.hover?.stops ?? []).map((s) => s.title),
	]).filter((said) => INSTANT.test(said));

/**
 * Everything a key reads out at a stop: the stop when a key moves to it, and each of its values
 * when a key chooses it, a value that opens in its spoken form.
 */
function readOut(stop: HoverStop, index: number, spoken: ReturnType<typeof selectOf>["spoken"]) {
	return stop.items.flatMap((chosen, item) =>
		(["stop", "item"] as const).map((moved) =>
			liveText({ index, via: "key", item, moved }, stop, { said: spoken?.(stop, chosen) }),
		),
	);
}

/**
 * Everything a key reads out in the world, under a drill that names each mark by its row's raw
 * x cell, as the dashboards name a mark that opens (an hour by its instant).
 */
const keyed = () =>
	WORLD.flatMap((at) => {
		const { spoken } = selectOf(rawNamedProps(at.answer, at.kind), at.plan);
		return (at.scene.hover?.stops ?? []).flatMap((stop, index) => readOut(stop, index, spoken));
	});

/** Whether a time chart's stops, by the first instant of their buckets, do not run in time order. */
function outOfTime(at: Drawn) {
	const starts = new Map(at.answer.time?.buckets.map((b) => [b.label, Date.parse(b.from)]));
	const froms = (at.scene.hover?.stops ?? []).map((stop) => starts.get(stop.key));
	const known = froms.flatMap((from) => (from === undefined ? [] : [from]));
	const rising = known.toSorted((a, b) => a - b);
	return known.length !== froms.length || JSON.stringify(known) !== JSON.stringify(rising);
}

/** The scenes of answers over time. */
const timed = () => WORLD.filter((at) => at.answer.time !== undefined);

/** The table's filled cells, against every item's text, for a scene. */
function tableOf(scene: Scene) {
	const { container } = render(<SceneTable scene={scene} />);
	const filled = [...container.querySelectorAll("td")].flatMap((td) =>
		td.textContent === "" ? [] : [td.textContent],
	);
	cleanup();
	const items = (scene.hover?.stops ?? []).flatMap((stop) => stop.items.map((item) => item.value));
	return { filled: filled.toSorted(), items: items.toSorted() };
}

describe("a tile's hover stops", () => {
	it("open, value by value, the row each value names", () => {
		expect(WORLD.filter((at) => at.plan.seriesOf !== undefined).length).toBeGreaterThan(10);
		expect(wrongRows()).toEqual([]);
	});

	it("offer to open a value exactly when its row opens, never on a row sealed closed", () => {
		expect(onClosed()).toBeGreaterThan(5);
		expect(WORLD.flatMap((at) => wrongOffers(at))).toEqual([]);
	});

	it("never name a bucket by a raw instant, in a title, a summary, or what a key reads out", () => {
		expect(rawNames()).toEqual([]);
		expect(keyed().filter((said) => said.includes(ENGLISH.drillMark(""))).length).toBeGreaterThan(
			20,
		);
		expect(keyed().filter((said) => INSTANT.test(said))).toEqual([]);
	});

	it("run in time order over time, whatever order the rows came in", () => {
		expect(timed().length).toBeGreaterThan(10);
		expect(
			timed()
				.filter((at) => outOfTime(at))
				.map((at) => at.scene.summary),
		).toEqual([]);
	});
});

describe("the hidden table", () => {
	it("says each hover item exactly once", () => {
		const unequal = WORLD.map((at) => tableOf(at.scene)).filter(
			(table) => JSON.stringify(table.filled) !== JSON.stringify(table.items),
		);
		expect(unequal).toEqual([]);
	});
});
