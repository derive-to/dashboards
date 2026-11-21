import type { ResultCell, ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DashboardsProvider, type TileRendererProps } from "../src/index";
import { toSeries } from "../src/series";
import { chartColors, type SeriesSlots, seriesSlots } from "../src/series-slots";
import { Tile } from "../src/Tile";
import { fakeClient, receipt } from "./fake";

/**
 * A series' place in the palette follows the series, not where it is drawn. The rules: a filter
 * never repaints a survivor; two values of one field never share a place; every tile of a
 * dashboard agrees; and a field whose values the model declares places them in the model's
 * order, whatever is drawn. Each is checked on every combination of a small world of values.
 */
const week: ResultColumn = {
	id: "t",
	role: "time",
	label: "Week",
	type: "time",
	member: "task.createdAt",
	grain: "week",
};
const count: ResultColumn = { id: "m1", role: "measure", label: "Tasks", type: "int" };
const field = (name: string, values?: readonly string[]): ResultColumn => ({
	id: "d1",
	role: "dimension",
	label: name,
	type: "string",
	member: `task.${name}`,
	...(values === undefined ? {} : { values }),
});
const status = field("status");

type Answer = Pick<TileAnswer, "columns" | "rows" | "time">;

/** A weekly answer split by a field, one row per value named. */
const splitBy = (values: readonly ResultCell[], by: ResultColumn = status): Answer => ({
	columns: [week, by, count],
	rows: values.map((value) => ["2026-11-09", value, 1]),
});

/** Each series' place by its label, drawn against a book. */
const places = (answer: Answer, book?: SeriesSlots) =>
	Object.fromEntries(toSeries(answer, {}, book).series.map((s) => [s.label, s.slot]));

const VALUES = ["todo", "doing", "done", "blocked"];

/** Every way to keep some of the values, in every order of two or more. */
const subsets = VALUES.flatMap((_v, i) =>
	VALUES.slice(i).map((_w, j) => VALUES.slice(i, i + j + 1)),
).flatMap((kept) => [kept, kept.toReversed()]);

describe("a series' place in the palette", () => {
	it("is kept by every survivor of a filter, whatever the filter leaves and in whatever order", () => {
		for (const kept of subsets) {
			const book = seriesSlots();
			const before = places(splitBy(VALUES), book);
			const after = places(splitBy(kept), book);
			for (const value of kept) expect(after[value]).toBe(before[value]);
		}
	});

	it("is never shared by two values of one field, in whatever order they are first drawn", () => {
		for (const order of [VALUES, VALUES.toReversed(), ["done", "todo", "blocked", "doing"]]) {
			const book = seriesSlots();
			const seen = order.map((value) => places(splitBy([value]), book)[value]);
			expect(new Set(seen)).toEqual(new Set([0, 1, 2, 3]));
		}
	});

	it("is the same on every tile of a dashboard, which share one book", () => {
		const book = seriesSlots();
		const first = places(splitBy(["done", "todo"]), book);
		const second = places(splitBy(["todo", "blocked", "done"]), book);
		expect(second["done"]).toBe(first["done"]);
		expect(second["todo"]).toBe(first["todo"]);
		expect(new Set(Object.values(second)).size).toBe(3);
	});

	it("is the model's order for a field that declares its values, with no book to remember it", () => {
		const declared = field("status", ["todo", "doing", "done"]);
		// A value the model does not declare ("blocked") takes a place after the ones it does.
		const place: Record<string, number> = { todo: 0, doing: 1, done: 2, blocked: 3 };
		for (const kept of subsets) {
			const expected = Object.fromEntries(kept.map((value) => [value, place[value]]));
			expect(places(splitBy(kept, declared))).toEqual(expected);
		}
	});

	it("is counted for each field apart: a status and a priority do not take each other's places", () => {
		const book = seriesSlots();
		expect(places(splitBy(["done", "todo"]), book)).toEqual({ done: 0, todo: 1 });
		expect(places(splitBy(["high", "low"], field("priority")), book)).toEqual({ high: 0, low: 1 });
	});

	it("is not given to Other, which is always the quiet grey", () => {
		const drawn = toSeries(splitBy(["done", { mark: "other" }]), {}).series;
		expect(drawn.map((s) => [s.key, s.slot])).toEqual([
			['s"done"', 0],
			["other", undefined],
		]);
	});

	it("is a value's place among the values drawn, when each series is a measure", () => {
		const answer: Answer = {
			columns: [week, count, { ...count, id: "m2", label: "Done" }],
			rows: [["2026-11-09", 3, 1]],
		};
		expect(places(answer)).toEqual({ Tasks: 0, Done: 1 });
	});
});

describe("a tile drawn on its own, outside a dashboard", () => {
	afterEach(cleanup);

	it("keeps one book of its own: a filter repaints no series of it", () => {
		const drawn: Record<string, number | undefined>[] = [];
		const probe = (props: TileRendererProps) => {
			drawn.push(places(props.answer, props.slots));
			return null;
		};
		const renderers = { probe };
		const client = fakeClient([]);
		const widget = { kind: "probe", title: "By status", queries: {} };
		const tile = (values: readonly string[]) => (
			<DashboardsProvider client={client} renderers={renderers}>
				<Tile
					widgetId="w"
					widget={widget}
					loading={false}
					result={{ widgetId: "w", ...splitBy(values), status: "complete", receipt }}
				/>
			</DashboardsProvider>
		);
		const view = render(tile(["todo", "doing", "done"]));
		view.rerender(tile(["done"]));
		expect(drawn.at(0)).toEqual({ todo: 0, doing: 1, done: 2 });
		expect(drawn.at(-1)).toEqual({ done: 2 });
	});
});

describe("an answer whose columns carry no role, from a server one release back", () => {
	it("is still read: a chart draws it by what each column's id names", () => {
		const bare = ({ role: _role, ...column }: ResultColumn) => column;
		// SAFETY: the shape an older server sends, which the types of this release refuse.
		const answer = {
			columns: [week, status, count].map((column) => bare(column)),
			rows: splitBy(["done"]).rows,
		} as unknown as Answer;
		const drawn = toSeries(answer, {});
		expect(drawn.series.map((s) => s.label)).toEqual(["done"]);
		expect(drawn.points).toHaveLength(1);
	});
});

describe("the colours of one chart", () => {
	const slots = (list: readonly number[]) => list.map((slot) => ({ slot }));

	it("are each series' own slot's while no two meet", () => {
		expect(chartColors(slots([0, 2, 5]), 6)).toEqual([0, 2, 5]);
	});

	it("stay apart for every chart of up to a palette of series, whatever slots they hold", () => {
		// Every way to pick up to three slots from 0 to 13, in a palette of six.
		const picks = Array.from({ length: 14 }, (_v, i) => i);
		for (const a of picks)
			for (const b of picks)
				for (const c of picks) {
					const chosen = [...new Set([a, b, c])];
					expect(new Set(chartColors(slots(chosen), 6)).size).toBe(chosen.length);
				}
	});

	it("are shared only past the palette: a seventh series takes the first colour again", () => {
		expect(chartColors(slots([0, 1, 2, 3, 4, 5, 6]), 6).at(-1)).toBe(0);
	});

	it("keep the lower slot on its own colour and move the higher, whichever is drawn first", () => {
		expect(chartColors(slots([6, 0]), 6)).toEqual([1, 0]);
		expect(chartColors(slots([0, 6]), 6)).toEqual([0, 1]);
	});

	it("give a series with no slot none: Other is not of the palette", () => {
		expect(chartColors([{ slot: 1 }, {}], 6)).toEqual([1, undefined]);
	});
});

describe("a value whose field starts to declare it", () => {
	it("moves to the model's place, and no other value of the field is left sharing it", () => {
		const book = seriesSlots();
		expect(places(splitBy(["done"]), book)).toEqual({ done: 0 });
		const declared = field("status", ["todo", "done"]);
		expect(places(splitBy(["todo", "done"], declared), book)).toEqual({ todo: 0, done: 1 });
	});
});

describe("the time a chart draws on", () => {
	const time = {
		grain: "week" as const,
		buckets: [
			{ label: "2026-11-09", from: "2026-11-09T05:00:00Z", to: "2026-11-16T05:00:00Z" },
			{
				label: "2026-11-16",
				from: "2026-11-16T05:00:00Z",
				to: "2026-11-23T05:00:00Z",
				partial: "end" as const,
			},
		],
	};
	const rows = [
		["2026-11-09", "done", 4],
		["2026-11-16", "done", 1],
		["2026-11-09", "todo", 2],
	] as const;

	it("is each point's bucket as the server names it, in the points' order, the running one marked", () => {
		const drawn = toSeries({ columns: [week, status, count], rows, time }, { locale: "en-US" });
		expect(drawn.points).toHaveLength(2);
		expect(drawn.buckets).toEqual(time.buckets);
	});

	it("is left out when the answer names no buckets, or its x axis is not time", () => {
		expect(toSeries({ columns: [week, status, count], rows }, {}).buckets).toBeUndefined();
		const byStatus = { columns: [status, count], rows: [["done", 4]] as const, time };
		expect(toSeries(byStatus, {}).buckets).toBeUndefined();
	});
});
