import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
	defineKind,
	documentKindIssues,
	editedKindIssues,
	kindsWith,
	kitKinds,
	newDoc,
	readOptions,
	registeredKindIssues,
	type Widget,
} from "../src/index";

/** A hospital ward's bed map: one query, and options saved a year ago in another shape. */
const ward = defineKind("ward", {
	label: "Ward map",
	options: z.object({
		columns: z.int().min(1).max(12).default(4),
		names: z.boolean().default(true),
	}),
	queries: { beds: "required" },
	smallest: { w: 4, h: 3 },
	start: () => ({ options: {}, size: { w: 6, h: 5 } }),
	upgrade: ({ perRow, ...saved }) => (perRow === undefined ? saved : { ...saved, columns: perRow }),
});
const beds: Widget["queries"] = {
	beds: { kind: "aggregate", source: "bed", measures: [{ id: "n", measure: "bed.count" }] },
};
const widget = (more: Partial<Widget> = {}): Widget => ({
	kind: "ward",
	title: "North",
	queries: beds,
	...more,
});
const doc = (w: Widget) => ({ ...newDoc("Ward"), widgets: { a: w } });
const kinds = kindsWith([ward]);

describe("a kind of the host's own", () => {
	it("reads its options checked, with defaults, whatever shape they were saved in", () => {
		expect(readOptions(ward, { perRow: 6 })).toMatchObject({
			ok: true,
			options: { columns: 6, names: true },
		});
		expect(readOptions(ward, { columns: 99 })).toMatchObject({ ok: false });
		const broken = { ...ward, upgrade: () => JSON.parse("{") as Record<string, unknown> };
		expect(readOptions(broken, {})).toMatchObject({
			ok: false,
			issues: [{ code: "KIND_OPTIONS_INVALID" }],
		});
	});

	it("keeps the frame's own options out of the kind's schema", () => {
		const strict = defineKind("strict", {
			label: "Strict",
			options: z.strictObject({ body: z.string() }),
			queries: {},
			start: () => ({ options: { body: "" }, size: { w: 4, h: 2 } }),
		});
		expect(readOptions(strict, { body: "x", keepFilters: true }).ok).toBe(true);
	});

	it("is checked where an edit changed it, and never where one only moved or renamed it", () => {
		const bad = widget({ display: { columns: 99 } });
		expect(editedKindIssues(doc(widget()), doc(bad), kinds)[0]?.code).toBe("KIND_OPTIONS_INVALID");
		expect(editedKindIssues(doc(bad), doc({ ...bad, title: "South" }), kinds)).toEqual([]);
	});

	it("asks for the queries it needs and refuses one it has no name for", () => {
		const codes = (queries: Widget["queries"]) =>
			editedKindIssues(newDoc("Ward"), doc(widget({ queries })), kinds).map((i) => i.code);
		expect(codes({})).toEqual(["KIND_QUERY_MISSING"]);
		expect(codes({ ...beds, bed: beds.beds as never })).toEqual(["KIND_QUERY_UNKNOWN"]);
	});

	it("leaves a kind nobody here knows as it is", () => {
		expect(documentKindIssues(doc(widget({ kind: "gone", display: { any: 1 } })), kinds)).toEqual(
			[],
		);
	});
});

describe("registering kinds", () => {
	it("refuses a name the library or another kind has, and a schema that answers late", () => {
		const late = defineKind("late", {
			label: "Late",
			options: z.object({ a: z.string() }).refine(() => Promise.resolve(true)),
			queries: {},
			start: () => ({ options: { a: "" }, size: { w: 2, h: 2 } }),
		});
		const taken = { ...ward, name: "number" };
		expect(registeredKindIssues([ward]).length).toBe(0);
		expect(registeredKindIssues([ward, ward]).map((i) => i.path)).toEqual([["kinds", 1]]);
		expect(registeredKindIssues([taken]).length).toBe(1);
		expect(registeredKindIssues([late]).length).toBe(1);
		// One whose start reads the host's context, which there is none of here, is asked all the same.
		const reads = defineKind("reads", {
			label: "Reads",
			options: z.object({}).refine(() => Promise.resolve(true)),
			queries: {},
			start: ({ context }: { context: { desk: string } }) => ({
				title: context.desk,
				options: {},
				size: { w: 2, h: 2 },
			}),
		});
		expect(registeredKindIssues([reads]).length).toBe(1);
	});

	it("starts every one of the library's own kinds with options it accepts", () => {
		const refused = Object.values(kitKinds).filter((kind) => {
			const start = kind.start({ scope: newDoc("x").scope, tab: "main", context: undefined });
			return !readOptions(kind, { ...start.options }).ok;
		});
		expect(refused.map((kind) => kind.name)).toEqual([]);
	});
});
