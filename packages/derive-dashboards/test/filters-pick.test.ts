import type { CanFn, Doc, SlicesResponse } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { queryProvider } from "../src/query-provider";
import { withinBudget } from "../src/slices";
import { call, doc, fixtureOptions } from "./fixture";

/**
 * A filter a viewer writes (the pick of a `filters` control) is a way to read the fields it
 * names: which rows come back tells their values. So it holds values only, never a viewer
 * reference the server would fill in and send back, and each field it reads is asked of the
 * host's `can` as a free question is, whether or not the host asks on every read
 * (`THREAT-MODEL.md`). On every path a pick reaches: a tile, a stream of tiles, a tile's records,
 * its drill, and the slices a client answers tiles from.
 */

const WHERE = { id: "where", label: "Filters", kind: "filters" } as const;
// The fixture's tile, over a range of days so a slice can answer it.
const RANGE = { from: "2026-10-30T00:00:00Z", to: "2026-11-05T00:00:00Z" };
const byStatus = doc.widgets.byStatus;
const DOC = {
	...doc,
	controls: [...doc.controls, WHERE],
	widgets: {
		byStatus: {
			...byStatus,
			queries: {
				main: { ...byStatus?.queries.main, time: { dimension: "task.createdAt", range: RANGE } },
			},
		},
	},
} as Doc;
const { handler } = deriveDashboards(fixtureOptions(DOC).options);
const D = "default:tasks";

const pickOf = (filter: object) => ({ where: { bySource: { task: filter } } });
const STATUS = { member: "task.status", op: "equals", values: ["done"] };

/** Every endpoint a pick reaches, each asked once for a viewer under these picks. */
async function everyPath(viewer: string, picks: object, host?: { handler: typeof handler }) {
	const own = host ?? { handler };
	const tile = { dashboardId: D, widgetId: "byStatus", picks };
	const drill = {
		state: {
			origin: { kind: "dashboard", dashboardId: D, widgetId: "byStatus", picks },
			execution: "x",
			path: [],
			view: { by: "items" },
		},
	};
	const [one, stream, records, drilled, slices] = await Promise.all([
		call("/dashboards/tile", viewer, tile, own),
		call(
			"/dashboards/tiles",
			viewer,
			{ dashboardId: D, picks, tiles: [{ widgetId: "byStatus" }] },
			own,
		),
		call("/dashboards/records", viewer, tile, own),
		call("/dashboards/drill", viewer, drill, own),
		call("/dashboards/slices", viewer, { dashboardId: D, widgets: ["byStatus"], picks }, own),
	]);
	const line = stream.body.results?.[0];
	return { one, stream, line, records, drilled, slices };
}

/** A host that lets no one question the task source freely, though they read its tiles. */
const notTask: CanFn = (_viewer, _verb, resource) =>
	!(resource.kind === "source" && resource.id === "task");

describe("a filter a viewer writes", () => {
	it("is refused where it names a viewer's own value, on every path, and nothing of it is read back", async () => {
		const picks = pickOf({ member: "task.status", op: "equals", viewer: "attributes.secret" });
		const { one, stream, records, drilled, slices } = await everyPath("admin", picks);
		for (const refused of [one, stream, records, drilled, slices]) {
			expect(refused.status).toBe(400);
			expect(JSON.stringify(refused.body)).toContain("holds values only");
		}
	});

	it("is refused on a field the host does not let the viewer read, though they read the dashboard", async () => {
		// `narrow` may not read task.status (`can`), and the host does not ask on every read.
		const picks = pickOf(STATUS);
		const { one, line, records, slices } = await everyPath("narrow", picks);
		expect(one.status).toBe(403);
		expect(line?.error?.code).toBe("FORBIDDEN");
		expect(records.status).toBe(403);
		expect(slices.status).toBe(403);
		// The same dashboard, with no pick of theirs, still reads.
		expect((await everyPath("narrow", {})).one.status).toBe(200);
	});

	it("is refused on a source the host does not let the viewer question, though they read its tiles", async () => {
		const sourceless = deriveDashboards({
			...fixtureOptions(DOC).options,
			access: { can: notTask },
		});
		const { one, line, records, slices } = await everyPath("admin", pickOf(STATUS), sourceless);
		// The drill is asked with no seal of a real tile: it is refused before access is asked.
		expect([one.status, records.status, slices.status]).toEqual([403, 403, 403]);
		expect(line?.error?.code).toBe("FORBIDDEN");
		// With no pick of theirs the tiles read, and no field is one they may filter in the browser.
		const plain = await everyPath("admin", {}, sourceless);
		expect(plain.one.status).toBe(200);
		expect((plain.slices.body as unknown as SlicesResponse).filterable).toEqual([]);
	});

	it("is refused on a sensitive field, and on a field through a join the viewer may not read", async () => {
		const sensitive = await everyPath(
			"admin",
			pickOf({ member: "task.owner", op: "equals", values: ["u1"] }),
		);
		expect(sensitive.one.status).toBe(403);
		expect(sensitive.slices.status).toBe(403);
	});

	it("reads for a viewer the host lets read its fields, and its slices say which fields they may filter on", async () => {
		const { one, line, slices } = await everyPath("admin", pickOf(STATUS));
		expect(one.status).toBe(200);
		expect(line?.error).toBeUndefined();
		const sliced = slices.body as unknown as SlicesResponse;
		expect(slices.status).toBe(200);
		expect(sliced.filterable).toContain("task.status");
		expect(sliced.filterable).not.toContain("task.owner");
	});

	it("is refused past its limits: too deep, too many conditions, too many sources", async () => {
		let deep: object = STATUS;
		for (let i = 0; i < 13; i++) deep = { not: deep };
		const many = { any: Array.from({ length: 100 }, () => ({ all: [STATUS, STATUS, STATUS] })) };
		const asked = await Promise.all(
			[deep, many].map((filter) => everyPath("admin", pickOf(filter))),
		);
		expect(asked.map(({ one, slices }) => [one.status, slices.status])).toEqual([
			[400, 400],
			[400, 400],
		]);
		const sources = Object.fromEntries(
			Array.from({ length: 21 }, (_, i) => [`s${String(i)}`, STATUS]),
		);
		const wide = await call(
			"/dashboards/tile",
			"admin",
			{ dashboardId: D, widgetId: "byStatus", picks: { where: { bySource: sources } } },
			{ handler },
		);
		expect(wide.status).toBe(400);
	});
});

describe("slices on a host's own terms", () => {
	const body = { dashboardId: D, widgets: ["byStatus"] };

	it("are served under the host's required filters, as its tiles are, and answer the tile the server does", async () => {
		const required = () =>
			[{ on: "task", filter: { member: "task.status", op: "equals", values: ["done"] } }] as const;
		const options = { ...fixtureOptions(DOC).options, compose: { required } };
		const own = deriveDashboards(options);
		const sliced = (await call("/dashboards/slices", "admin", body, { handler: own.handler }))
			.body as unknown as SlicesResponse;
		expect(sliced.slices).toHaveLength(1);
		expect(sliced.tiles[0]).toMatchObject({ widgetId: "byStatus", slice: 0 });
		// Only the done tasks are in the slice: the required filter was read with it.
		expect(sliced.slices[0]).toMatchObject({
			rows: [
				[expect.anything(), "done", expect.anything()],
				[expect.anything(), "done", expect.anything()],
			],
		});
		expect(sliced.policy).toEqual({});
	});

	it("send the row cap the server cuts at, its default too", async () => {
		const sliced = (await call("/dashboards/slices", "admin", body, { handler }))
			.body as unknown as SlicesResponse;
		expect(sliced.maxRows).toBe(5000);
	});

	it.each([
		["not turned on", {}],
		["turned off", { slices: false }],
	])("are none where the host has them %s, and every tile is the server's", async (_, query) => {
		const off = deriveDashboards({ ...fixtureOptions(DOC).options, query });
		const answer = await call("/dashboards/slices", "admin", body, { handler: off.handler });
		const sliced = answer.body as unknown as SlicesResponse;
		expect(sliced.slices).toEqual([]);
		expect(sliced.tiles).toEqual([{ widgetId: "byStatus", unfit: "off" }]);
	});

	it("are sent within a budget of rows for the tab, the first asked first: a slice past it is refused whole", () => {
		const slice = {
			source: "task",
			clock: "task.createdAt",
			fields: [],
			columns: [],
			range: RANGE,
		};
		const read = (n: number) => ({ slice, rows: Array.from({ length: n }, () => []) });
		const sent = withinBudget([read(3), read(4), read(2), read(1)], 8);
		expect(sent).toMatchObject([
			{ rows: { length: 3 } },
			{ rows: { length: 4 } },
			{ error: { code: "SLICE_INCOMPLETE" } },
			{ rows: { length: 1 } },
		]);
	});

	it("say which tiles the server does not drill", async () => {
		const options = { ...fixtureOptions(DOC).options, drill: false };
		const own = deriveDashboards(options);
		const sliced = (await call("/dashboards/slices", "admin", body, { handler: own.handler }))
			.body as unknown as SlicesResponse;
		expect(sliced.tiles[0]).toMatchObject({ widgetId: "byStatus", drills: false });
	});
});

describe("a query provider's group limit", () => {
	it("is a whole number, 2 or more", () => {
		const answer = () => Promise.resolve({ rows: [] });
		for (const groups of [0, 1, -1, 1.5, Number.NaN])
			expect(() => queryProvider({ answer, groups })).toThrow(/whole number, 2 or more/u);
		expect(() => queryProvider({ answer, groups: 2 })).not.toThrow();
	});
});
