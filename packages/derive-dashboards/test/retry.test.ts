import type { DashAdapter } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { inTransaction } from "../src/store/rows";

/** An adapter whose transactions fail with `failures` in turn, then succeed. */
function flaky(failures: readonly ("unique" | "other")[]) {
	let calls = 0;
	const fake = {
		transaction: (work: (tx: DashAdapter) => Promise<unknown>) => {
			const failure = failures[calls];
			calls += 1;
			return failure === undefined ? work(db) : Promise.reject(new Error(failure));
		},
		classifyError: (error: unknown) =>
			error instanceof Error && error.message === "unique" ? "unique" : "other",
	};
	// Only the two members inTransaction uses.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	const db = fake as unknown as DashAdapter;
	return { db, calls: () => calls };
}

describe("a write that lost a race", () => {
	it("runs again and returns the attempt that won", async () => {
		const { db, calls } = flaky(["unique", "unique"]);
		await expect(inTransaction(db, () => Promise.resolve("done"))).resolves.toBe("done");
		expect(calls()).toBe(3);
	});

	it("is answered as retryable after three losses, and never retries any other failure", async () => {
		await expect(
			inTransaction(flaky(["unique", "unique", "unique"]).db, () => Promise.resolve(1)),
		).rejects.toMatchObject({ code: "RETRYABLE" });
		const other = flaky(["other"]);
		await expect(inTransaction(other.db, () => Promise.resolve(1))).rejects.toThrow("other");
		expect(other.calls()).toBe(1);
	});
});
