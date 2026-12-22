import type { DrillAnswer, ProviderRecords, ProviderRecordsRead } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { deriveDashboards, queryProvider } from "../src/index";
import { doc, model } from "./drill-doc";
import { drill, stateFor } from "./drill-fixture";

/**
 * A search and an order of a drill's whole list: read by whoever serves the rows, page by page,
 * and refused where they did not say they can, so a list never shows one that was not applied.
 */

const by = (view: object) => ({ view: { by: "items", ...view } });
const byTitle = { member: "task.title", dir: "asc" };
const ids = (r: { body: { view?: { items?: { id: string }[] } } }) =>
	r.body.view?.items?.map((i) => i.id);

describe("an order the reader chose, over the library's own engine", () => {
	it("orders the whole list, page after page, and says so", async () => {
		const state = await stateFor("a", "byStatus", "open", by({ order: byTitle }));
		const first = await drill("a", state, { limit: 1 });
		expect(ids(first)).toEqual(["t1"]);
		expect(first.body.view).toMatchObject({
			sorted: { ...byTitle, time: false },
			can: { sort: expect.arrayContaining([{ member: "task.title", dirs: ["asc", "desc"] }]) },
		});
		const after = first.body.view?.next;
		expect(ids(await drill("a", state, { limit: 1, after }))).toEqual(["t2"]);
		// The cursor is of this order only.
		const other = { ...state, ...by({ order: { ...byTitle, dir: "desc" } }) };
		expect((await drill("a", other, { limit: 1, after })).body.error).toBeDefined();
	});

	it("is refused by a field the reader may not see, which the list does not offer either", async () => {
		const order = { member: "task.owner", dir: "asc" };
		const plain = await drill("a", await stateFor("a", "byStatus", "open"));
		expect(JSON.stringify(plain.body.view?.["can"])).not.toContain(order.member);
		const refused = await drill("a", await stateFor("a", "byStatus", "open", by({ order })));
		expect(refused.body.error?.code).toBe("DRILL_UNSUPPORTED");
	});

	it("refuses a search, which it does not do", async () => {
		const state = await stateFor("a", "byStatus", "open", by({ search: "login" }));
		expect((await drill("a", state)).body.error?.code).toBe("DRILL_UNSUPPORTED");
	});
});

/** The task dashboard over a provider, its records answered by `records`. */
function provided(records: (read: ProviderRecordsRead) => Partial<ProviderRecords>) {
	const reads: ProviderRecordsRead[] = [];
	const dash = deriveDashboards({
		drill: true,
		model,
		viewer: () => ({ id: "u1", tenant: { org: "a" }, roles: [] }),
		access: { can: () => true },
		dashboards: [{ key: "tasks", document: doc }],
		connections: {
			main: queryProvider({
				answer: (read) =>
					Promise.resolve({
						rows: [
							[
								...(read.query.dimensions ?? []).map(() => "open"),
								...(read.query.measures ?? []).map(() => 2),
							],
						],
					}),
				records: (read) => {
					reads.push(read);
					return Promise.resolve({ rows: [read.columns.map(() => null)], ...records(read) });
				},
			}),
		},
	});
	const post = async (path: string, body: unknown) => {
		const response = await dash.handler(
			new Request(`http://app.test/api/dashboards${path}`, {
				method: "POST",
				body: JSON.stringify(body),
			}),
		);
		// The handler's own answer, read as its type.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		return (await response.json()) as DrillAnswer & { error?: { code: string } };
	};
	const open = async (view: object) => {
		const at = { dashboardId: "default:tasks", widgetId: "byStatus" };
		const tile = (await post("/dashboards/tile", at)) as unknown as {
			drill: { execution: string; answer: string };
		};
		const state = {
			origin: { kind: "dashboard", ...at, picks: {} },
			execution: tile.drill.execution,
			path: [`${tile.drill.answer}#0`],
			view: { by: "items", ...view },
		};
		return post("/dashboards/drill", { state });
	};
	return { open, reads };
}

describe("a provider's search and order", () => {
	const can = { search: true as const, sort: [{ member: "task.title", dirs: ["asc" as const] }] };

	it("are given with the clicked measure, and shown where it says it can", async () => {
		const { open, reads } = provided(() => ({ can, truncated: true }));
		const answer = await open({ search: "login", order: byTitle });
		expect(reads[0]).toMatchObject({ search: "login", order: [byTitle], measure: "m1" });
		expect(answer.view).toMatchObject({ can, truncated: true, sorted: byTitle });
	});

	it("are refused where it does not, while the model's own order never is", async () => {
		const { open } = provided(() => ({}));
		expect((await open({})).error).toBeUndefined();
		expect((await open({ search: "login" })).error?.code).toBe("DRILL_UNSUPPORTED");
		expect((await open({ order: byTitle })).error?.code).toBe("DRILL_UNSUPPORTED");
	});
});
