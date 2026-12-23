import { describe, expect, it } from "vitest";
import { comparisonIssues } from "../src/document/display-comparisons";
import {
	type ComparisonFields,
	comparisonsByQuery,
	DISPLAY_OPTIONS,
	defineModel,
	entriesNamed,
	entryNamed,
	namesValues,
	refusedDisplayOptions,
	SHARED_OPTIONS,
	type StoredQuery,
} from "../src/index";

// The facts about a display that core exports for an editor to read instead of restating:
// which options name values of the query, which every kind takes, and which comparisons the
// query alone refuses. Each is checked against the check that uses it, over every case.

describe("an option that names values of the query", () => {
	const query: StoredQuery = {
		kind: "aggregate",
		source: "orders",
		dimensions: [{ id: "plan", member: "plan" }],
		measures: [{ id: "n", measure: "count" }],
	};
	const cases = Object.entries(DISPLAY_OPTIONS).flatMap(([kind, options]) =>
		Object.keys(options).map((option) => [kind, option] as const),
	);

	it.each(cases)(
		"a %s's %s names values exactly when a name that is none is refused",
		(kind, option) => {
			const widget = {
				kind,
				title: "Orders",
				queries: { main: query },
				display: { [option]: "plan" },
			};
			expect(refusedDisplayOptions(widget).length > 0).toBe(namesValues(kind, option));
		},
	);

	it("is no option of a host's own kind, nor a name every object has", () => {
		expect(namesValues("pie", "value")).toBe(false);
		expect(namesValues("constructor", "value")).toBe(false);
		expect(namesValues("number", "constructor")).toBe(false);
	});
});

describe("the options every kind takes", () => {
	it.each(Object.entries(DISPLAY_OPTIONS))("a %s takes each, of the same type", (_, options) => {
		for (const name of SHARED_OPTIONS) expect(Object.hasOwn(options, name)).toBe(true);
	});

	it("are the date range and filters kept, the words for no rows, its own zone and the queries beside", () => {
		expect(SHARED_OPTIONS).toEqual([
			"keepDateRange",
			"keepFilters",
			"empty",
			"calendarTimezone",
			"compareQueries",
		]);
	});
});

describe("the comparisons a table's query alone refuses", () => {
	const model = defineModel({
		version: 1,
		sources: {
			offer: {
				in: "db",
				table: "offer",
				key: ["id"],
				measures: { shown: { kind: "count", merge: "sum" } },
				dimensions: {
					kind: { kind: "string", column: "kind", collation: "binary" },
					coupon: { kind: "string", column: "coupon", collation: "binary" },
				},
				drill: { prefer: ["kind", "coupon"] },
			},
		},
	});
	const grouped = (...fields: string[]): StoredQuery => ({
		kind: "aggregate",
		source: "offer",
		dimensions: fields.map((member, index) => ({ id: `g${String(index)}`, member })),
		measures: [{ id: "n", measure: "offer.shown" }],
	});
	const COMPARISONS: Record<string, ComparisonFields> = {
		ByKind: ["offer.kind"],
		ByCoupon: ["offer.coupon"],
		Both: ["offer.kind", "offer.coupon"],
	};
	const issuesOf = (query: StoredQuery | undefined) =>
		comparisonIssues(query, COMPARISONS, model, { path: [], author: false });

	it.each([
		["no query", undefined],
		["a query with no group", grouped()],
	])("refuses them all with %s, as the check does", (_, query) => {
		expect(comparisonsByQuery(query, COMPARISONS)).toEqual({ grouped: false });
		expect(issuesOf(query)).toMatchObject([{ path: [] }]);
	});

	it.each([
		["offer.kind", ["ByKind", "Both"]],
		["offer.coupon", ["ByCoupon", "Both"]],
	])(
		"refuses each key that names %s, which the query groups by, as the check does",
		(field, refused) => {
			expect(comparisonsByQuery(grouped(field), COMPARISONS)).toEqual({
				grouped: true,
				fixed: new Set([field]),
				refused,
			});
			const named = new Set(issuesOf(grouped(field)).map((issue) => issue.path[0]));
			expect(refused.filter((key) => !named.has(key))).toEqual([]);
		},
	);
});

describe("the entry of a query a display's name means", () => {
	// A group whose own id is the alias a measure's column has in an answer: the hard case.
	const named: StoredQuery = {
		kind: "aggregate",
		source: "order",
		measures: [
			{ id: "count", measure: "order.count" },
			{ id: "revenue", measure: "order.revenue" },
		],
		dimensions: [{ id: "m2", member: "order.plan" }],
	};

	it.each([
		["an entry's own id is that entry", "revenue", "revenue"],
		["an answer's alias is the entry whose column it is", "m1", "count"],
		["an own id wins over the alias another entry has", "m2", "m2"],
		["a group's alias is the group", "d1", "m2"],
	])("%s", (_, name, entry) => {
		expect(entryNamed(named, name)).toBe(entry);
	});

	it("is none for a name the query does not have, or one every object has", () => {
		expect(entryNamed(named, "plan")).toBeUndefined();
		expect(entryNamed(named, "toString")).toBeUndefined();
	});

	it("reads an option's value, a text or a list of them, leaving out what names nothing", () => {
		expect(entriesNamed(named, "m1")).toEqual(["count"]);
		expect(entriesNamed(named, ["revenue", "gone", "d1", 3])).toEqual(["revenue", "m2"]);
		expect(entriesNamed(named, { a: 1 })).toEqual([]);
		expect(entriesNamed(undefined, "count")).toEqual([]);
	});
});
