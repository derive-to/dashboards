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
					return new Promise((resolve) => {
						setTimeout(() => {
							resolve([[1]]);
						}, 20);
					});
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

	it.each([
		{ status: 400, code: "QUERY_INVALID", follow: "rejected", calls: 1 },
		{ status: 504, code: "QUERY_TIMEOUT", follow: "fulfilled", calls: 2 },
	] as const)("preserves the later caller's budget after $code", async (example) => {
		const first = Promise.withResolvers<HostRows>();
		const answer = vi.fn<CustomSource["answer"]>();
		answer.mockReturnValueOnce(first.promise).mockResolvedValue([[1]]);
		const same = sharedReads().forSource({ kind: "custom", answer }, 10);
		const { signal } = new AbortController();
		const deadline = Date.now() + 1_000;
		const a = same.answer(request, { signal, deadline });
		const b = same.answer(request, { signal, deadline: deadline + 1 });
		const settled = Promise.allSettled([a, b]);
		const error = new HttpError(example.status, example.code, "read failed");
		first.reject(error);
		const [early, later] = await settled;
		expect(early).toEqual({ status: "rejected", reason: error });
		expect(later.status).toBe(example.follow);
		expect(answer).toHaveBeenCalledTimes(example.calls);
	});
});
