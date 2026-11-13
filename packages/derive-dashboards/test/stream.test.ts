import { describe, expect, it, vi } from "vitest";
import { streamLines } from "../src/tiles";
import { call, dash } from "./fixture";

describe("tiles by reference", () => {
	it("streams one line per tile, then done", async () => {
		const response = await dash.handler(
			new Request("http://app.test/api/dashboards/dashboards/tiles", {
				method: "POST",
				headers: { "x-viewer": "admin" },
				body: JSON.stringify({
					dashboardId: "default:tasks",
					tiles: [{ widgetId: "byStatus" }, { widgetId: "nope" }],
				}),
			}),
		);
		expect(response.headers.get("content-type")).toBe("application/x-ndjson; charset=utf-8");
		const lines = (await response.text())
			.trim()
			.split("\n")
			.map((l): unknown => JSON.parse(l));
		expect(lines).toHaveLength(3);
		expect(lines).toContainEqual({
			i: 1,
			ok: false,
			error: { code: "TILE_UNKNOWN", message: 'There is no widget "nope".' },
		});
		expect(lines).toContainEqual(expect.objectContaining({ i: 0, ok: true }));
		expect(lines.at(-1)).toEqual({ done: true });
	});

	it("answers one tile as JSON, and refuses an unknown one with its code", async () => {
		const one = await call("/dashboards/tile", "member", {
			dashboardId: "default:tasks",
			widgetId: "byStatus",
		});
		expect(one.body).toMatchObject({
			rows: [
				["done", { t: "int", v: "1" }],
				["open", { t: "int", v: "1" }],
			],
		});
		expect(
			await call("/dashboards/tile", "member", { dashboardId: "default:tasks", widgetId: "nope" }),
		).toMatchObject({ status: 400, body: { error: { code: "TILE_UNKNOWN" } } });
	});

	it("gives every answer a receipt of what was read and under which filter", async () => {
		const one = await call("/dashboards/tile", "admin", {
			dashboardId: "default:tasks",
			widgetId: "byStatus",
			picks: { status: { op: "equals", values: ["open"] } },
		});
		expect(one.body).toMatchObject({
			status: "complete",
			receipt: {
				provider: "builtin",
				trust: "builtin",
				sources: ["task"],
				answeredBy: "base",
				calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
				rowsReturned: 1,
				filter: { all: [{ member: "task.status", op: "equals", values: ["open"] }] },
				coverage: { applied: ["status"], dropped: [] },
				warnings: [],
			},
		});
		expect(one.body).toHaveProperty("receipt.queryHash", expect.stringMatching(/^[0-9a-f]{64}$/u));
	});
});

describe("streaming lines", () => {
	/** Ten jobs that each finish when told to, counting how many run at once. */
	function jobs() {
		const state = { running: 0, most: 0, started: 0 };
		const finish: (() => void)[] = [];
		const list = Array.from({ length: 10 }, (_, i) => async () => {
			state.started++;
			state.running++;
			state.most = Math.max(state.most, state.running);
			await new Promise<void>((resolve) => {
				finish.push(resolve);
			});
			state.running--;
			return i;
		});
		return { state, finish, list };
	}

	it("runs at most the width at once and yields each answer as it finishes", async () => {
		const { state, finish, list } = jobs();
		const lines = streamLines(list, 3);
		const got: unknown[] = [];
		const drained = (async () => {
			for await (const line of lines) got.push(line);
		})();
		// Finish the oldest running job, one at a time, until all ten are done.
		for (let round = 0; round < 10; round++) {
			// oxlint-disable-next-line no-await-in-loop -- each round waits for the stream to move
			await vi.waitFor(() => {
				expect(finish.length).toBeGreaterThan(round);
			});
			finish[round]?.();
		}
		await drained;
		expect(state.most).toBe(3);
		const answers = Array.from({ length: 10 }, (_, i) => ({ i, ok: true, result: i }));
		expect(got).toEqual([...answers, { done: true }]);
	});

	it("starts no more jobs once the reader stops", async () => {
		const { state, finish, list } = jobs();
		const lines = streamLines(list, 2);
		const first = lines.next();
		await vi.waitFor(() => {
			expect(finish).toHaveLength(2);
		});
		finish[0]?.();
		expect(await first).toMatchObject({ value: { i: 0, ok: true, result: 0 } });
		await lines.return(null);
		expect(state.started).toBe(3);
	});
});
