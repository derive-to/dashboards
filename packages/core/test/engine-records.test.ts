import type { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { fixtureDatabase, session } from "../conformance/pglite";
import { readRecords, sqlReader } from "../src/engine/index";
import type { ReadSession } from "../src/index";
import { calendar, events, NOW, single } from "./fixtures/statements";

/**
 * How many statements a records page after another runs: it starts after the last row by
 * keyset, never by offset. Its rows are checked against the reference source by
 * `records.laws` and `records-order.test.ts`; this pins the shape.
 */
/** A session that counts the statements it runs, and keeps their text. */
function counted(on: PGlite) {
	const texts: string[] = [];
	const inner = session(on);
	const run: ReadSession["run"] = (statement) => {
		texts.push(statement.text);
		return inner.run(statement);
	};
	return { session: { run }, texts };
}

/** Every records page of 2 rows, each after the last: how many rows, and statements per page. */
async function pagesOf(on: PGlite, input: Parameters<typeof readRecords>[0]) {
	const { session: s, texts } = counted(on);
	const counts: number[] = [];
	let read = 0;
	let after: string | undefined;
	do {
		const before = texts.length;
		const ask = { limit: 2, ...(after === undefined ? {} : { after }) };
		// oxlint-disable-next-line no-await-in-loop -- each page starts after the last one
		const page = await readRecords(input, ask, sqlReader(s));
		counts.push(texts.length - before);
		read += page.rows.length;
		after = page.next;
	} while (after !== undefined);
	return { read, counts, texts };
}

describe("a records page after another", () => {
	it("starts after the last row by keyset: a full page in one statement, the last one past the nulls", async () => {
		const own = await fixtureDatabase(single, { event: events });
		const viewer = { channel: "user" as const, viewer: { id: "u1" } };
		const query = {
			kind: "aggregate" as const,
			source: "event",
			measures: [{ id: "m1" as const, measure: "event.count" }],
		};
		const input = { model: single, query, principal: viewer, now: NOW, calendar };
		const { read, counts, texts } = await pagesOf(own, input);
		await own.close();
		// By the key: a, b; then c, d, from past b; then f, the key's range short of a page, so
		// the rows where the key is null are read too.
		expect(read).toBe(events.length);
		expect(counts).toEqual([1, 1, 2]);
		expect(texts.some((t) => t.includes("OFFSET"))).toBe(false);
	});
});
