import { describe, expect, it } from "vitest";
import { z } from "zod";
import { displaySchema, extEntrySchema, parseDocument } from "../src/schema/document";
import * as inputs from "../src/schema/index";
import { MAP_GUARD } from "../src/schema/strict";
import { fullDocument } from "./strict-fixtures";
import { guardedMapsIn, isStrict, mapsIn, objectsIn } from "./strict-walk";

/**
 * Strictness, by construction: every schema of input core exports is built of objects made by
 * the one `strict` helper, so a key a shape does not have is refused at any depth with the key it
 * most likely meant, never dropped. A dropped key is how a `lock` one level too high once left a
 * dashboard unlocked. `strict-inputs.laws.test.ts` holds the same on inputs, key by key.
 */

/** The only objects that keep keys of their own: a renderer's display options and a plugin's ext data. */
const OPEN = new Set<unknown>([displaySchema, extEntrySchema]);

/** Answers the server writes, read by a client: not input, and loose so an older client reads a newer server. */
const ANSWERS = new Set(["tileLineSchema"]);

const RESERVED = ["__proto__", "constructor", "prototype"];

const exported = Object.entries(inputs).filter(([name]) => !ANSWERS.has(name));

/** Each exported schema's objects that are not built by `strict`, named by their keys. */
const loose = () =>
	exported.flatMap(([name, schema]) =>
		objectsIn(schema)
			.filter((object) => !OPEN.has(object) && !isStrict(object))
			.map((object) => `${name}: { ${Object.keys(object.shape).join(", ")} }`),
	);

/** Each exported schema's maps whose key takes a name JavaScript objects reserve. */
const unsafeMaps = () =>
	exported.flatMap(([name, schema]) =>
		mapsIn(schema)
			.filter((map) => RESERVED.some((key) => z.safeParse(map.def.keyType, key).success))
			.map(() => name),
	);

describe("every schema of input", () => {
	it("is built of `strict` objects, except the renderer's display options and a plugin's ext data", () => {
		expect(exported.flatMap(([, schema]) => objectsIn(schema)).length).toBeGreaterThan(100);
		expect(loose()).toEqual([]);
	});

	it("keys every map by a name that is never one JavaScript objects reserve", () => {
		expect(exported.flatMap(([, schema]) => mapsIn(schema)).length).toBeGreaterThan(3);
		expect(unsafeMaps()).toEqual([]);
	});

	it("reads every map through `map`, whose guard sees a key zod's record skips", () => {
		const unguarded = exported.flatMap(([name, schema]) => {
			const guarded = new Set(guardedMapsIn(schema, MAP_GUARD).map((m) => m.record));
			return mapsIn(schema)
				.filter((record) => !guarded.has(record))
				.map(() => name);
		});
		expect(unguarded).toEqual([]);
	});

	it.each(RESERVED)("refuses %s as a key of every map, from JSON too, at its path", (reserved) => {
		const accepted = exported.flatMap(([name, schema]) =>
			guardedMapsIn(schema, MAP_GUARD)
				.filter(({ map }) => {
					const parsed = map.safeParse(JSON.parse(`{${JSON.stringify(reserved)}: null}`));
					return parsed.success || !parsed.error.issues.some((i) => i.path[0] === reserved);
				})
				.map(() => name),
		);
		expect(guardedMapsIn(inputs.documentSchema, MAP_GUARD).length).toBeGreaterThan(3);
		expect(accepted).toEqual([]);
	});
});

describe("a JSON `__proto__` key in a map of a document or of picks", () => {
	const json = (text: string): unknown => JSON.parse(text);
	const widget = JSON.stringify(fullDocument.widgets.w);
	const filter = JSON.stringify(fullDocument.scope.bySource.job);
	it.each([
		["widgets", { widgets: json(`{"__proto__": ${widget}}`) }, ["widgets", "__proto__"]],
		[
			"scope.bySource",
			{ scope: { bySource: json(`{"__proto__": ${filter}}`) } },
			["scope", "bySource", "__proto__"],
		],
		["ext", { ext: json('{"__proto__": {"v": 1}}') }, ["ext", "__proto__"]],
	])("refuses one in %s, at its path, never dropping it", (_name, change, path) => {
		expect(refusal({ ...fullDocument, ...change }, path)).toContain("is reserved");
	});

	it("refuses one in picks", () => {
		const parsed = inputs.picksSchema.safeParse(
			json('{"__proto__": {"op": "equals", "values": ["x"]}}'),
		);
		expect(parsed.success).toBe(false);
		expect(parsed.error?.issues[0]?.path).toEqual(["__proto__"]);
	});
});

/** The problem a document is refused with at a path, or "accepted". */
function refusal(doc: unknown, path: readonly (string | number)[]): string {
	const parsed = parseDocument(doc);
	if (parsed.ok) return "accepted";
	const at = parsed.issues.find((i) => JSON.stringify(i.path) === JSON.stringify(path));
	return at?.message ?? JSON.stringify(parsed.issues);
}

describe("a misplaced or misspelt lock in a document", () => {
	const base = { ...fullDocument, scope: { bySource: {} } };
	const lock = fullDocument.scope.lock;
	const [entry] = lock;
	const layout = [{ widget: "w", x: 0, y: 0, w: 4, h: 2, hidden: true }];
	it.each([
		["a lock at the root", { ...base, lock }, [], 'Unknown key "lock".'],
		[
			"scope.locks",
			{ ...base, scope: { bySource: {}, locks: lock } },
			["scope"],
			'Did you mean "lock"?',
		],
		[
			"a widget's quries",
			{ ...base, widgets: { w: { ...fullDocument.widgets.w, quries: {} } } },
			["widgets", "w"],
			'Did you mean "queries"?',
		],
		[
			"a layout item's hidden",
			{ ...base, tabs: [{ id: "main", title: "O", layout }] },
			["tabs", 0, "layout", 0],
			'Unknown key "hidden".',
		],
		[
			"a lock entry's troughh",
			{ ...fullDocument, scope: { ...fullDocument.scope, lock: [{ ...entry, troughh: "team" }] } },
			["scope", "lock", 0],
			'Did you mean "through"?',
		],
	])("refuses %s, naming it where it is", (_name, doc, path, says) => {
		expect(refusal(doc, path)).toContain(says);
	});
});
