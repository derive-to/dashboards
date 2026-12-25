import { canonical, type WireQuery } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { sha256 } from "../src/cache";
import { isRevisionOf, revisionOf } from "../src/drill-identity";
import { deriveDashboards } from "../src/index";
import { drill, stateFor, tile } from "./drill-fixture";
import { call, fixtureOptions } from "./fixture";

/**
 * A drill can only narrow, and is never a grant: a selection opens only for the tenant and
 * the tile it was made for, every check runs again for the person asking, and an items cursor
 * pages only the drill it came from.
 */

describe("a drill can only narrow", () => {
	it("refuses a selection altered, made for another tenant, or for another tile", async () => {
		const state = await stateFor("a", "byStatus", "open");
		const [selection = ""] = state.path;
		const altered = {
			...state,
			path: [`AAAAAAAAAAAAAAAA${selection.slice(selection.indexOf("."))}`],
		};
		expect((await drill("a", altered)).body.error?.code).toBe("SELECTION_INVALID");
		const theirs = await stateFor("b", "byStatus", "open");
		expect((await drill("a", theirs)).body.error?.code).toBe("SELECTION_INVALID");
		const elsewhere = { ...state, origin: { ...state.origin, widgetId: "top" } };
		expect((await drill("a", elsewhere)).body.error?.code).toBe("SELECTION_INVALID");
	});

	it("reads only the viewer's own tenant", async () => {
		const b = await drill("b", await stateFor("b", "byStatus", "open"));
		expect(b.body.view?.items?.map((i) => i.key?.["id"])).toEqual(["t9"]);
	});

	it("offers no hidden, sensitive or drill: false field, nor one the viewer may not read", async () => {
		const own = await drill(
			"a",
			await stateFor("a", "byStatus", "done", {
				view: { by: "breakdown", member: "task.team.name" },
			}),
		);
		expect(own.body.view?.offered?.map((f) => f.id)).not.toContain("task.owner");
		expect(own.body.view?.offered?.map((f) => f.id)).not.toContain("task.body");
		const state = await stateFor("n", "byStatus", "done", {
			view: { by: "breakdown", member: "task.priority" },
		});
		const refused = await drill("n", state);
		expect(refused.body.error?.code).toBe("DRILL_UNSUPPORTED");
	});

	it("lists items only for a viewer who may see the source's records", async () => {
		const drawn = await tile("n", "byStatus");
		expect(drawn.drill).toMatchObject({ withoutItems: ["m1"] });
		const { body } = await drill("n", await stateFor("n", "byStatus", "open"));
		expect(body.error?.code).toBe("DRILL_UNSUPPORTED");
	});

	it("binds an items cursor to its drill", async () => {
		const open = await stateFor("a", "byStatus", "open");
		const first = await drill("a", open, { limit: 1 });
		expect(first.body.view?.next).toBeTypeOf("string");
		const done = await stateFor("a", "byStatus", "done");
		const forged = await drill("a", done, { limit: 1, after: first.body.view?.next });
		expect(forged.body.error?.code).toBe("CURSOR_INVALID");
		const next = await drill("a", open, { limit: 1, after: first.body.view?.next });
		expect(next.body.view?.items?.map((i) => i.key?.["id"])).toEqual(["t1"]);
	});
});

const BY_STATUS = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.count" }],
	dimensions: [{ id: "d1", member: "task.status" }],
};

describe("a drill of a query whose names change", () => {
	const named = (label: string, measure = "task.count"): WireQuery => ({
		kind: "aggregate",
		source: "task",
		measures: [{ id: "m1", measure, label }],
		dimensions: [{ id: "d1", member: "task.status", label }],
	});

	it("opens with other names, and is stale with another measure", async () => {
		const revision = await revisionOf(named("Tasks"));
		expect(await isRevisionOf(revision, named("Aufgaben"))).toBe(true);
		expect(await isRevisionOf(revision, named("Tasks", "task.points"))).toBe(false);
	});

	it("opens a link sealed with the names in it", async () => {
		const sealed = (await sha256(canonical(named("Tasks")))).slice(0, 32);
		expect(await isRevisionOf(sealed, named("Tasks"))).toBe(true);
	});
});

describe("a drill under a host's context", () => {
	it("is stale under another context, and opens under the one it was drawn under", async () => {
		const state = await stateFor("a", "byStatus", "open", {}, { region: "eu" });
		expect((await drill("a", state, undefined, { region: "eu" })).status).toBe(200);
		const other = await drill("a", state, undefined, { region: "us" });
		expect(other.status).toBe(409);
		expect(other.body.error?.code).toBe("DRILL_STALE");
		expect((await drill("a", state)).body.error?.code).toBe("DRILL_STALE");
	});

	it("pages its items only under the context and for the viewer that opened them", async () => {
		const state = await stateFor("a", "byStatus", "open", {}, { region: "eu" });
		const first = await drill("a", state, { limit: 1 }, { region: "eu" });
		const after = first.body.view?.next;
		expect(after).toBeTypeOf("string");
		expect(
			(await drill("a", state, { limit: 1, after }, { region: "eu" })).body.view?.items,
		).toHaveLength(1);
		const elsewhere = await drill("a", state, { limit: 1, after }, { region: "us" });
		expect(elsewhere.body.error?.code).toBe("DRILL_STALE");
		const someoneElse = await drill("a2", state, { limit: 1, after }, { region: "eu" });
		expect(someoneElse.body.error?.code).toBe("CURSOR_INVALID");
	});
});

describe("drill-in, on by default", () => {
	it("drills with no option set, and is off for the whole server with drill: false", async () => {
		const { drill: _on, ...options } = fixtureOptions().options;
		const ask = async (dash: ReturnType<typeof deriveDashboards>) => ({
			answer: await call("/query/run", "admin", { query: BY_STATUS }, { handler: dash.handler }),
			refused: await call(
				"/query/drill",
				"admin",
				{ state: { origin: { kind: "query", query: BY_STATUS }, path: [] } },
				{ handler: dash.handler },
			),
		});
		const on = await ask(deriveDashboards(options));
		expect(on.answer.body.drill).toBeDefined();
		const off = await ask(deriveDashboards({ ...options, drill: false }));
		expect(off.answer.status).toBe(200);
		expect(off.answer.body.drill).toBeUndefined();
		expect(off.refused.status).toBe(403);
		expect(off.refused.body.error).toMatchObject({ code: "DRILL_DENIED" });
	});

	it("is off for a query of a measure the model says not to drill", async () => {
		const { options } = fixtureOptions();
		const model = countNotDrilled(options.model);
		const run = (dash: ReturnType<typeof deriveDashboards>) =>
			call("/query/run", "admin", { query: BY_STATUS }, { handler: dash.handler });
		const drilled = await run(deriveDashboards(options));
		const kept = await run(deriveDashboards({ ...options, model }));
		expect(drilled.body.drill).toBeDefined();
		expect(kept.status).toBe(200);
		expect(kept.body.drill).toBeUndefined();
	});
});

/** The fixture's model with `task.count` marked not to drill. */
function countNotDrilled(model: ReturnType<typeof fixtureOptions>["options"]["model"]) {
	const task = model.sources["task"];
	const count = task?.measures["count"];
	if (task === undefined || count === undefined) throw new Error("The fixture has no task.count.");
	const measures = { ...task.measures, count: { ...count, drill: false as const } };
	return { ...model, sources: { ...model.sources, task: { ...task, measures } } };
}
