import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { checkConformance, DATASET, memorySource } from "../src/conformance/index";
import type { CustomSource, ReadFilter } from "../src/engine/index";
import { groupedReadSchema, recordsReadSchema } from "../src/schema/index";

/** Every column leaf (tenant and row policy) left out of a filter. */
function withoutColumns(f: ReadFilter): ReadFilter {
	if ("all" in f)
		return { all: f.all.filter((x) => !("column" in x)).map((x) => withoutColumns(x)) };
	if ("any" in f) return { any: f.any.map((x) => withoutColumns(x)) };
	if ("not" in f) return { not: withoutColumns(f.not) };
	if ("exists" in f) return { exists: { ...f.exists, where: withoutColumns(f.exists.where) } };
	return f;
}

/** A source that records every request its JSON Schema refuses, then answers it. */
function schemaChecked(real: CustomSource, issues: unknown[]): CustomSource {
	const refused = (parsed: { success: boolean; error?: { issues: unknown } }) => {
		if (!parsed.success) issues.push(parsed.error?.issues);
	};
	return {
		kind: "custom",
		answer: (request, context) => {
			refused(groupedReadSchema.safeParse(request));
			return real.answer(request, context);
		},
		records: (request, context) => {
			refused(recordsReadSchema.safeParse(request));
			return real.records?.(request, context) ?? Promise.resolve([]);
		},
	};
}

describe("the conformance kit", () => {
	it("passes the reference source on every case, records included, after loading the dataset", async () => {
		const loaded: unknown[] = [];
		const source = memorySource(DATASET.tables);
		const report = await checkConformance({
			source,
			load: (dataset) => {
				loaded.push(dataset);
				return Promise.resolve();
			},
		});
		expect(loaded).toEqual([DATASET]);
		expect(report.mismatches).toEqual([]);
		expect(report.cases).toBeGreaterThan(300);
		expect(report.passed).toBe(report.cases);
	}, 60_000);

	it("reports a source that ignores the tenant and the row policy, on the isolation cases", async () => {
		const real = memorySource(DATASET.tables);
		const leaky: CustomSource = {
			kind: "custom",
			answer: (request, context) =>
				real.answer({ ...request, where: withoutColumns(request.where) }, context),
		};
		const report = await checkConformance({ source: leaky });
		const names = report.mismatches.map((m) => m.name);
		expect(names.some((n) => n.includes("an owner of o2"))).toBe(true);
		expect(names.some((n) => n.includes("another owner of o1 (u2)"))).toBe(true);
		expect(report.passed).toBeLessThan(report.cases);
	}, 60_000);

	it("sends only requests its published JSON Schemas accept", async () => {
		const issues: unknown[] = [];
		await checkConformance({ source: schemaChecked(memorySource(DATASET.tables), issues) });
		expect(issues).toEqual([]);
	}, 60_000);

	it("gives its dataset as Postgres SQL that holds the same rows", async () => {
		const db = new PGlite();
		try {
			await db.exec(DATASET.sql);
			for (const [table, rows] of Object.entries(DATASET.tables)) {
				// oxlint-disable-next-line no-await-in-loop -- one table at a time
				const result = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${table}"`);
				expect(result.rows[0]?.n).toBe(rows.length);
			}
		} finally {
			await db.close();
		}
	});
});
