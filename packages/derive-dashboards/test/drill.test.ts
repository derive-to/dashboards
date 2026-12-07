import { describe, expect, it } from "vitest";
import { deeperPath, drill, post, ref, rowAt, stateFor, tile } from "./drill-fixture";

/**
 * A click sends back a selection the server sealed from the answer it drew; the drill reads the
 * tile's own query narrowed by it, and keeps its numbers apart: the value, the item count, the
 * list.
 */

const keys = (body: Awaited<ReturnType<typeof drill>>["body"]) =>
	body.view?.items?.map((i) => i.key?.id);

describe("a tile's answer", () => {
	it("carries its execution and the answer sealed once, never a value in the clear", async () => {
		const answer = await tile("a", "byStatus");
		expect(answer.drill?.answer).toMatch(/^[\w-]+\.[\w-]+$/u);
		expect(answer.drill?.closed).toBeUndefined();
		expect(JSON.stringify(answer.drill)).not.toMatch(/open|done|status/u);
	});
});

describe("a drill into a bar", () => {
	it("opens a small group on its items, counted by its own query", async () => {
		const state = await stateFor("a", "byStatus", "open", { view: { by: "breakdown" } });
		const { body } = await drill("a", state);
		expect(body.state?.view).toEqual({ by: "items" });
		expect(body.summary).toMatchObject({
			value: { t: "int", v: "2" },
			itemCount: { t: "int", v: "2" },
			semantics: "rows",
			// Of the chart's own total, read from the answer it drew: no statement reads it again.
			share: { value: 0.5, of: "tile" },
		});
		expect(keys(body)).toEqual(["t2", "t1"]);
		// The server's itemLinks: a browser opens each item with no copy of the templates.
		expect(body.view?.items?.map((i) => i.link)).toEqual(["/tasks/t2", "/tasks/t1"]);
		expect(body.path).toEqual([{ label: "Status", value: "open", kind: "group" }]);
	});

	it("lists safe default columns, and names the field the path fixes so a list leaves it out", async () => {
		const { body } = await drill("a", await stateFor("a", "byStatus", "open"));
		expect(body.view?.columns?.map((c) => c.member)).toEqual([
			"task.status",
			"task.priority",
			"task.title",
			"task.createdAt",
		]);
		expect(body.view?.fixed).toEqual(["task.status"]);
		expect(body.view?.items?.[0]?.values).toEqual({
			"task.status": "open",
			"task.priority": "low",
			"task.title": "Ship export",
			"task.createdAt": "2026-11-02T10:00:00.000000Z",
		});
	});

	it("breaks down by an offered field, each row a selection to go deeper", async () => {
		const view = { by: "breakdown", member: "task.team.name" };
		const state = await stateFor("a", "byStatus", "open", { view });
		const { body } = await drill("a", state);
		// Free text (a title) is not offered unless the model prefers it.
		expect(body.view?.offered?.map((f) => f.id)).toEqual(["task.team.name", "task.priority"]);
		expect(body.view?.answer?.rows).toEqual([["Core", { t: "int", v: "2" }]]);
		const path = deeperPath(body);
		expect(keys((await drill("a", { ...state, path, view: { by: "items" } })).body)).toEqual([
			"t2",
			"t1",
		]);
	});

	it("keeps a Breakdown's search in the state it answers with", async () => {
		// A client caches an answer under the state it answers with: a state without its search
		// would hold the searched rows under the unsearched view, so clearing the search would
		// show them again and never ask.
		const view = { by: "breakdown", member: "task.team.name", search: "co" };
		const searched = await drill("a", await stateFor("a", "byStatus", "open", { view }));
		expect(searched.body.state?.["view"]).toEqual(view);
		const { search: _search, ...plain } = view;
		const cleared = await drill("a", await stateFor("a", "byStatus", "open", { view: plain }));
		expect(cleared.body.state?.["view"]).toEqual(plain);
	});

	it("drills Other as the rows outside the exact groups kept, and a day as its window", async () => {
		const other = await drill("a", await stateFor("a", "top", { mark: "other" }));
		expect(keys(other.body)?.toSorted()).toEqual(["t3", "t4"]);
		const day = await drill("a", await stateFor("a", "perDay", "2026-11-03"));
		expect(keys(day.body)?.toSorted()).toEqual(["t3", "t4"]);
	});

	it("names its line on a tile of two, and lists a distinct count's values", async () => {
		const unnamed = await drill("a", await stateFor("a", "two", "open"));
		expect(unnamed.body.error?.code).toBe("SELECTION_INVALID");
		const { body } = await drill("a", await stateFor("a", "two", "open", { entry: "m2" }));
		expect(body.summary?.semantics).toBe("distinct");
		expect(body.view?.items?.map((i) => i.values.count)).toEqual([
			{ t: "int", v: "1" },
			{ t: "int", v: "1" },
		]);
	});

	it("drills a free query from its answer", async () => {
		const query = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [{ id: "d1", member: "task.status" }],
		};
		const { body: answer } = await post("/query/run", "a", { query });
		const at = rowAt(answer, "open");
		const state = {
			origin: { kind: "query", query },
			execution: answer.drill?.execution,
			path: [ref(answer.drill, at)],
			view: { by: "items" },
		};
		expect(keys((await post("/query/drill", "a", { state })).body)).toEqual(["t2", "t1"]);
	});
});
