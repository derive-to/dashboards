import { describe, expect, it } from "vitest";
import { type PostgresStoreOptions, postgresStore } from "../src/index";

describe("postgresStore", () => {
	it("names a missing transaction before any write, with where to look", () => {
		const run = () => Promise.resolve([]);
		const only = { run } as unknown as PostgresStoreOptions;
		expect(() => postgresStore(only)).toThrow(/needs a transaction.*quick-start\.md, step 4/u);
	});
});
