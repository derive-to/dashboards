import type { CustomSource, GroupedRead, HostRows } from "@derive-to/dashboards-core";
import { describe, expect, it, vi } from "vitest";
import { boundedCall } from "../src/bounded";
import { HttpError } from "../src/http";
import { sharedReads } from "../src/shared-reads";

const request: GroupedRead = {
	source: { name: "items", table: "items" },
	tenant: {},
	calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
	where: { all: [] },
	dimensions: [],
	measures: [{ kind: "count" }],
};

describe("a shared grouped read", () => {
	it("lets a later tile finish from a read after the first tile times out", async () => {
		vi.useFakeTimers();
		try {
			let calls = 0;
			const source: CustomSource = {
				kind: "custom",
				answer: () => {
					calls++;
					return new Promise((resolve) => setTimeout(() => resolve([[1]]), 20));
				},
			};
			const same = sharedReads().forSource(source, 10);
			const { signal } = new AbortController();
			const early = { signal, deadline: Date.now() + 10 };
			const later = { signal, deadline: Date.now() + 30 };
			const results = Promise.allSettled([
				boundedCall(early, () => same.answer(request, early)),
				boundedCall(later, () => same.answer(request, later)),
			]);
			await vi.advanceTimersByTimeAsync(30);
			expect(await results).toEqual([
				{ status: "rejected", reason: expect.objectContaining({ code: "QUERY_TIMEOUT" }) },
				{ status: "fulfilled", value: [[1]] },
			]);
			expect(calls).toBe(1);
		} finally {
			vi.useRealTimers();
		}
	});

	for (const code of ["QUERY_INVALID", "QUERY_TIMEOUT"] as const) {
		it(`keeps the later budget only after ${code}`, async () => {
			const first = Promise.withResolvers<HostRows>();
			let calls = 0;
			const source: CustomSource = {
				kind: "custom",
				answer: () => (++calls === 1 ? first.promise : Promise.resolve([[1]])),
			};
			const same = sharedReads().forSource(source, 10);
			const { signal } = new AbortController();
			const deadline = Date.now() + 1_000;
			const a = same.answer(request, { signal, deadline });
			const b = same.answer(request, { signal, deadline: deadline + 1 });
			const settled = Promise.allSettled([a, b]);
			const error = new HttpError(code === "QUERY_TIMEOUT" ? 504 : 400, code, "read failed");
			first.reject(error);
			expect(await settled).toEqual([
				{ status: "rejected", reason: error },
				code === "QUERY_TIMEOUT"
					? { status: "fulfilled", value: [[1]] }
					: { status: "rejected", reason: error },
			]);
			expect(calls).toBe(code === "QUERY_TIMEOUT" ? 2 : 1);
		});
	}
});
