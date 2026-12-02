import type { CustomSource, GroupedRead, HostRows } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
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
