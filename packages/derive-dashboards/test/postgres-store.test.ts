import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { decodeRow } from "../src/adapter/statement";
import { adapterSuite } from "../src/testing/index";
import { pgliteAdapter } from "./pglite-adapter";

adapterSuite("postgresStore on PGlite", () => {
	const db = new PGlite();
	return Promise.resolve({ adapter: pgliteAdapter(db), close: () => db.close() });
});

describe("a row the store's driver returns", () => {
	it("refuses a timestamp that is not a time as ANSWER_INVALID, naming its column", () => {
		const read = (value: unknown) => () => decodeRow("dd_dashboard", { created_at: value });
		expect(decodeRow("dd_dashboard", { created_at: 0 })).toEqual({
			created_at: "1970-01-01T00:00:00.000Z",
		});
		for (const value of [{}, "not a time"]) {
			expect(read(value)).toThrow(expect.objectContaining({ code: "ANSWER_INVALID" }));
			expect(read(value)).toThrow(/^Column "dd_dashboard.created_at": /u);
		}
	});
});
