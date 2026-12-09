import type { Doc, Picks, SlicesResponse, TileAnswer } from "@derive-to/dashboards-core";
import { type HeldSlice, localTile, sliceRows } from "@derive-to/dashboards-core/local";
import { describe, expect, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";

/**
 * A tile a client answers from its slice (`/dashboards/slices`, then `localTile`) is the tile the
 * server answers (`/dashboards/tiles`): the same rows, columns, buckets, comparison and whole, the
 * same coverage and range, for each viewer (the fixture's row rule keeps a member to their own
 * tasks) and each pick. Only the drill, which the server issues, and the receipt's timing differ.
 */

const RANGE = { from: "2026-10-30T00:00:00Z", to: "2026-11-05T00:00:00Z" };
const query = (more: object) => ({
	kind: "aggregate",
	source: "task",
	measures: [{ id: "n", measure: "task.count" }],
	time: { dimension: "task.createdAt", range: RANGE },
	...more,
});
const widget = (title: string, q: object) => ({
	kind: "table",
	title,
	queries: { main: query(q) },
});

const DOC: Doc = {
	specVersion: 1,
	meta: { title: "Local" },
	tabs: [{ id: "main", title: "Main", layout: [] }],
	widgets: {
		total: widget("Total", {}),
		byDay: widget("By day", {
			time: { dimension: "task.createdAt", grain: "day", range: RANGE, compare: "previous_period" },
			total: true,
		}),
		byStatus: widget("By status", {
			dimensions: [{ id: "s", member: "task.status" }],
			total: true,
		}),
		kept: { ...widget("Kept", {}), display: { keepFilters: true } },
	},
	controls: [
		{
			id: "status",
			label: "Status",
			kind: "filter",
			member: "task.status",
			ops: ["equals", "in"],
			values: "lookup",
			multi: true,
		},
		{ id: "where", label: "Filters", kind: "filters" },
	],
	scope: { bySource: {} },
} as Doc;

const WIDGETS = Object.keys(DOC.widgets);
const dash = deriveDashboards(fixtureOptions(DOC).options);
const handler = dash.handler;

const PICKS: Record<string, Picks> = {
	none: {},
	status: { status: { op: "equals", values: ["done"] } },
	"a filter tree": {
		where: {
			bySource: {
				task: {
					any: [
						{ member: "task.status", op: "equals", values: ["open"] },
						{ not: { member: "task.status", op: "in", values: ["done", "open"] } },
					],
				},
			},
		},
	},
};

/** What the server's answer and the local one must share: everything but the drill and the timing. */
const kept = (t: TileAnswer | undefined) => {
	if (t === undefined) return undefined;
	const { drill: _drill, receipt, ...rest } = t;
	return { ...rest, coverage: receipt.coverage, range: receipt.range };
};

describe("a tile answered from its slice", () => {
	for (const viewer of ["admin", "member"])
		for (const [name, picks] of Object.entries(PICKS))
			it(`is the server's tile, for ${viewer} with ${name}`, async () => {
				const read = await call(
					"/dashboards/slices",
					viewer,
					{ dashboardId: "default:tasks", widgets: WIDGETS, picks },
					{ handler },
				);
				expect(read.status).toBe(200);
				const sliced = read.body as unknown as SlicesResponse;
				const served = await call(
					"/dashboards/tiles",
					viewer,
					{ dashboardId: "default:tasks", tiles: WIDGETS.map((widgetId) => ({ widgetId })), picks },
					{ handler },
				);
				const answered = sliced.tiles.filter((t) => "slice" in t);
				expect(answered.map((t) => t.widgetId).toSorted()).toEqual(WIDGETS.toSorted());
				for (const tile of answered) {
					if (!("slice" in tile)) continue;
					const read = sliced.slices[tile.slice];
					if (read === undefined || "error" in read) throw new Error("A slice was refused.");
					const rows = sliceRows(read.slice, { rows: read.rows }, sliced.calendar);
					if (rows === undefined) throw new Error("A slice's rows did not read.");
					const slice: HeldSlice = { ...rows, labels: read.labels, receipt: read.receipt };
					const local = await localTile({
						model: sliced.model,
						doc: DOC,
						widgetId: tile.widgetId,
						picks,
						slice,
						columns: tile.columns,
						now: new Date(),
					});
					const server = served.body.results[WIDGETS.indexOf(tile.widgetId)] as TileAnswer;
					expect(kept(local)).toEqual(kept(server));
				}
			});

	it("sends the client no member a slice does not hold or read, and no storage", async () => {
		const read = await call(
			"/dashboards/slices",
			"admin",
			{ dashboardId: "default:tasks", widgets: WIDGETS },
			{ handler },
		);
		const { model } = read.body as unknown as SlicesResponse;
		const task = model.sources.task;
		expect(Object.keys(task?.dimensions ?? {}).toSorted()).toEqual(["createdAt", "status"]);
		expect(Object.keys(task?.measures ?? {})).toEqual(["count"]);
		expect(JSON.stringify(model)).not.toContain("owner");
		expect(task?.policy).toBe("all");
		expect(task?.table).toBe("task");
	});
});
