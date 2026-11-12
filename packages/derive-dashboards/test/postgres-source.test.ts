import { describe, expect, it } from "vitest";
import { postgresSource } from "../src/index";

const statement = { text: "SELECT 1", params: [] };
const options = (deadline: number, signal = new AbortController().signal) => ({
	signal,
	deadline,
	maxRows: 10,
});

describe("postgresSource", () => {
	it("reads one snapshot with the deadline as the statement timeout", async () => {
		const ran: string[] = [];
		const source = postgresSource({
			run: () => Promise.reject(new Error("not used with a transaction")),
			transaction: (fn) =>
				fn((text) => {
					ran.push(text);
					return Promise.resolve([[1]]);
				}),
		});
		const out = await source.session(options(Date.now() + 5000), (s) => s.run(statement));
		expect(out).toEqual({ value: { rows: [[1]] }, consistency: "snapshot" });
		expect(ran[0]).toBe("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
		expect(ran[1]).toMatch(/^SET LOCAL statement_timeout = \d+$/u);
		expect(ran[2]).toBe("SELECT 1");
	});

	it("refuses a statement past the deadline, and maps Postgres's cancel to the same code", async () => {
		const late = postgresSource({ run: () => Promise.resolve([]) });
		await expect(
			late.session(options(Date.now() - 1), (s) => s.run(statement)),
		).rejects.toMatchObject({
			status: 504,
			code: "QUERY_TIMEOUT",
		});
		const cancelled = postgresSource({
			run: () => Promise.reject(Object.assign(new Error("canceling statement"), { code: "57014" })),
		});
		await expect(
			cancelled.session(options(Date.now() + 5000), (s) => s.run(statement)),
		).rejects.toMatchObject({ code: "QUERY_TIMEOUT" });
	});

	it("runs nothing once the request is aborted", async () => {
		let calls = 0;
		const source = postgresSource({
			run: () => {
				calls++;
				return Promise.resolve([]);
			},
		});
		const controller = new AbortController();
		controller.abort();
		await expect(
			source.session(options(Date.now() + 5000, controller.signal), (s) => s.run(statement)),
		).rejects.toThrow("This operation was aborted");
		expect(calls).toBe(0);
	});
});
