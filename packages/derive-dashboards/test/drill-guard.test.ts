import { describe, expect, it, vi } from "vitest";
import { deriveDashboards } from "../src/index";
import { deeperPath, drill, executionOf, post, ref, rowAt, stateFor, tile } from "./drill-fixture";
import { fixtureOptions } from "./fixture";

/**
 * What a drill never gives away (Rules, section 4), one case per rule: a link opened by another
 * viewer carries nothing they saw; a step this viewer may not read is left out, never refused
 * whole, and never with a count; a source the model keeps from drilling gives no rows; a key a
 * sensitive field reads never leaves; the time and the columns a drill adds are checked as the
 * free-query rule says; and parts of two executions never mix.
 */

const ids = (body: Awaited<ReturnType<typeof drill>>["body"]) =>
	body.view?.items?.map((i) => i.key?.id);

describe("a server with no secret", () => {
	it("warns once, when it first gives a drill, that its links open only on this process", async () => {
		const warn = vi.spyOn(console, "warn").mockReturnValue();
		await tile("a", "byStatus");
		await tile("a", "byStatus");
		expect(warn.mock.calls.filter((c) => String(c[0]).includes("no `secret`"))).toHaveLength(1);
		warn.mockRestore();
	});

	it("warns when it starts in production, before any drill", () => {
		const warn = vi.spyOn(console, "warn").mockReturnValue();
		vi.stubEnv("NODE_ENV", "production");
		// The fixture sets no secret.
		deriveDashboards(fixtureOptions().options);
		vi.unstubAllEnvs();
		expect(warn.mock.calls.filter((c) => String(c[0]).includes("no `secret`"))).toHaveLength(1);
		warn.mockRestore();
	});
});

describe("a link opened by another viewer", () => {
	it("opens without the value they clicked, and says its counts are this viewer's", async () => {
		const state = await stateFor("a", "byStatus", "open");
		const own = await drill("a", state);
		expect(own.body.summary?.clicked).toEqual({ t: "int", v: "2" });
		const shared = await drill("a2", state);
		expect(shared.body.summary?.clicked).toBeUndefined();
		expect(shared.body.summary?.foreign).toBe(true);
		expect(ids(shared.body)).toEqual(["t2", "t1"]);
	});

	it("opens at the deepest step this viewer may read, without saying how many rows it left out", async () => {
		const byPriority = await stateFor("a", "byStatus", "open", {
			view: { by: "breakdown", member: "task.priority" },
		});
		const step = await drill("a", byPriority);
		const path = deeperPath(step.body);
		const deeper = { ...byPriority, path, view: { by: "items" } };
		expect((await drill("a", deeper)).body.path).toHaveLength(2);
		const cut = await drill("n", { ...deeper, view: { by: "trend" } });
		expect(cut.body.error).toBeUndefined();
		expect(cut.body.path).toHaveLength(1);
		expect(cut.body.summary?.omitted).toBe(true);
		expect(JSON.stringify(cut.body.summary)).not.toMatch(/clicked/u);
	});

	it("does not open in another tenant, says why honestly, and shows nothing of the sender's", async () => {
		const state = await stateFor("a", "byStatus", "open");
		const theirs = await drill("b", state);
		expect(theirs.status).toBe(400);
		expect(theirs.body.error?.code).toBe("SELECTION_INVALID");
		expect(theirs.body.error?.message).toMatch(/made in another tenant/u);
		expect(theirs.body.error?.message).not.toMatch(/out of date/u);
		expect(Object.keys(theirs.body)).toEqual(["error"]);
	});
});

describe("what a drill reads", () => {
	it("gives no rows of a source the model keeps from drilling, whatever the client asks", async () => {
		const notes = await tile("a", "notes");
		// Its answers carry nothing to drill with, so its marks do not open.
		expect(notes.drill).toBeUndefined();
		const state = {
			origin: { kind: "dashboard", dashboardId: "default:tasks", widgetId: "notes", picks: {} },
			execution: executionOf(notes),
			path: [],
			view: { by: "items" },
		};
		expect((await drill("a", state)).body.error?.code).toBe("DRILL_DENIED");
	});

	it("never carries a key a sensitive field reads: the id is an HMAC and there is no link", async () => {
		const { body } = await drill("a", await stateFor("a", "badges", "gold"));
		const item = body.view?.items?.[0];
		expect(item?.key).toBeUndefined();
		expect(item?.link).toBeUndefined();
		expect(item?.id).toMatch(/^[\w-]{22}$/u);
		expect(JSON.stringify(body)).not.toMatch(/"b1"|"b2"/u);
	});

	it("lists no rows to a viewer kept from the key's field: rows are ordered by their key", async () => {
		// Rows page in key order, so their order follows the key's values: whoever may not read
		// the sensitive field on the key is told the rows are not shown, on the tile and in a drill.
		const rows = await drill("a2", await stateFor("a2", "badges", "gold"));
		expect(rows.body.error).toMatchObject({
			code: "DRILL_UNSUPPORTED",
			message: "The rows of this source are not shown to this viewer.",
		});
		const page = await post("/dashboards/records", "a2", {
			dashboardId: "default:tasks",
			widgetId: "badges",
		});
		expect(page.status).toBe(403);
		expect(page.body.error?.message).toBe('"badge.code" is sensitive.');
		expect(JSON.stringify([rows.body, page.body])).not.toMatch(/"b1"|"b2"/u);
	});

	it("draws over time only by a time field the viewer may read", async () => {
		const own = await drill("a", await stateFor("a", "byStatus", "open"));
		expect(own.body.summary?.can?.trend?.ok).toBe(true);
		const { body } = await drill("t", await stateFor("t", "byStatus", "open"));
		expect(body.summary?.can?.trend).toMatchObject({ ok: false, code: "NO_TIME" });
		const trend = await drill(
			"t",
			await stateFor("t", "byStatus", "open", { view: { by: "trend" } }),
		);
		expect(trend.body.error?.code).toBe("DRILL_UNSUPPORTED");
	});

	it("lists only the columns the viewer may read, on a dashboard and on a free query", async () => {
		const { body } = await drill("t", await stateFor("t", "byStatus", "open"));
		expect(body.view?.columns?.map((c) => c.member)).not.toContain("task.title");
		const query = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [{ id: "d1", member: "task.status" }],
		};
		const { body: answer } = await post("/query/run", "t", { query });
		const state = {
			origin: { kind: "query", query },
			execution: answer.drill?.execution,
			path: [ref(answer.drill, rowAt(answer, "open"))],
			view: { by: "items" },
		};
		const free = await post("/query/drill", "t", { state });
		expect(free.body.view?.columns?.map((c) => c.member)).not.toContain("task.title");
	});

	it("refuses a step drawn under another execution of the same tile", async () => {
		const first = await stateFor("a", "byStatus", "open");
		const second = await stateFor("a", "byStatus", "done");
		const mixed = { ...first, execution: second.execution };
		expect((await drill("a", mixed)).body.error?.code).toBe("SELECTION_INVALID");
	});

	it("reads no summary when the client already has it", async () => {
		const state = await stateFor("a", "byStatus", "open");
		const { body } = await post("/dashboards/drill", "a", { state, summary: false });
		expect(body.summary).toBeUndefined();
		expect(ids(body)).toEqual(["t2", "t1"]);
	});
});

it.each([{ by: "comparison" }, { by: "trend", grain: "daily" }, { by: "unknown" }])(
	"identifies an invalid drill view in a valid dashboard origin",
	async (view) => {
		const state = await stateFor("a", "byStatus", "open");
		const result = await drill("a", { ...state, view });
		expect(result.status).toBe(400);
		expect(result.body.error).toMatchObject({
			code: "BODY_INVALID",
			message: expect.stringContaining("state.view"),
		});
	},
);

it.each([
	[{ last: 6, unit: "year", includeCurrent: true }, true],
	[{ from: "2026-11-01", to: "2026-11-05" }, false],
])("carries the reporting cutoff from a trend's query", async (range, throughNow) => {
	const query = {
		kind: "aggregate",
		source: "task",
		measures: [{ id: "m1", measure: "task.count" }],
		time: { dimension: "task.createdAt", range },
	};
	const { body } = await post("/query/run", "a", { query });
	const state = {
		origin: { kind: "query", query },
		execution: body.drill?.execution,
		path: [ref(body.drill, 0)],
		view: { by: "trend" },
	};
	const answer = await post("/query/drill", "a", { state });
	expect(answer.body.view).toMatchObject({ by: "trend", throughNow });
});
