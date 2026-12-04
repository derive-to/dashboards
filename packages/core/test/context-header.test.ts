import { describe, expect, it } from "vitest";
import { fullDocument } from "../laws/strict-fixtures";
import {
	admitJson,
	CONTEXT_MOST_BYTES,
	ContextShapeError,
	contextKeyOf,
	decodeContext,
	encodeContext,
} from "../src/index";

const refused = (f: () => unknown) => {
	try {
		f();
	} catch (error) {
		return error instanceof ContextShapeError ? error.code : "other";
	}
	return "accepted";
};

describe("a host's context on the wire", () => {
	it("goes and comes back as the same JSON, in any language", () => {
		const view = { region: "東京", picks: [1, 2.5, true, null], nested: { a: { b: "ü" } } };
		expect(decodeContext(encodeContext(view))).toEqual(view);
	});

	it("leaves out an object's undefined fields, as JSON does, and keeps null", () => {
		expect(admitJson({ a: undefined, b: null })).toEqual({ b: null });
	});

	it("refuses what JSON would change instead of coercing it", () => {
		expect(refused(() => admitJson({ n: Number.NaN }))).toBe("CONTEXT_INVALID");
		expect(refused(() => admitJson([1, undefined]))).toBe("CONTEXT_INVALID");
		const holey: unknown[] = [1];
		holey[2] = 3;
		expect(refused(() => admitJson(holey))).toBe("CONTEXT_INVALID");
		expect(refused(() => admitJson({ d: new Date(0) }))).toBe("CONTEXT_INVALID");
		expect(refused(() => admitJson({ m: new Map() }))).toBe("CONTEXT_INVALID");
		expect(refused(() => admitJson({ big: 1n }))).toBe("CONTEXT_INVALID");
	});

	it("refuses a context nested too deep, or too large, before sending or reading it", () => {
		let deep: unknown = 1;
		for (let i = 0; i < 40; i++) deep = { deep };
		expect(refused(() => encodeContext(deep))).toBe("CONTEXT_INVALID");
		expect(refused(() => encodeContext({ s: "x".repeat(CONTEXT_MOST_BYTES) }))).toBe(
			"CONTEXT_TOO_LARGE",
		);
		expect(refused(() => decodeContext("x".repeat(CONTEXT_MOST_BYTES + 1)))).toBe(
			"CONTEXT_TOO_LARGE",
		);
		expect(refused(() => decodeContext("not base64 json"))).toBe("CONTEXT_INVALID");
	});

	it("keys equal content alike whatever its order, and no context apart from null", () => {
		expect(contextKeyOf(admitJson({ a: 1, b: 2 }))).toBe(contextKeyOf(admitJson({ b: 2, a: 1 })));
		expect(contextKeyOf()).not.toBe(contextKeyOf(null));
	});

	it("keeps every key JSON can name as its own field, __proto__ and toJSON among them", () => {
		const sent = decodeContext(
			encodeContext(JSON.parse('{"__proto__":{"admin":true},"toJSON":"x"}')),
		);
		expect(Object.getPrototypeOf(sent)).toBe(Object.prototype);
		expect(Object.keys(sent as object)).toEqual(["__proto__", "toJSON"]);
		expect(Reflect.get(sent as object, "admin")).toBeUndefined();
		expect(contextKeyOf(sent)).not.toBe(contextKeyOf(admitJson({})));
	});

	it("freezes what it admits, so no one changes it after it is keyed", () => {
		const admitted = admitJson({ a: { b: [1] } }) as { a: { b: number[] } };
		expect(Object.isFrozen(admitted.a.b)).toBe(true);
	});
});

describe("a document from before variables were removed", () => {
	const base = fullDocument as Record<string, unknown>;

	it("reads without its variable controls, which never did anything", async () => {
		const { loadDocument } = await import("../src/schema/index");
		const loaded = loadDocument({
			...base,
			controls: [
				...(base["controls"] as unknown[]),
				{ id: "v", label: "Var", kind: "variable", variable: "status" },
			],
		});
		expect(loaded.ok).toBe(true);
	});

	it("reads what a plugin keeps in its own place, whatever its shape", async () => {
		const { loadDocument } = await import("../src/schema/index");
		const loaded = loadDocument({
			...base,
			ext: { mine: { v: 1, member: "s.status", op: "equals", variable: "status" } },
		});
		expect(loaded.ok).toBe(true);
	});

	it("refuses a filter on a variable, naming where it is", async () => {
		const { loadDocument, VARIABLE_LEAF_GONE } = await import("../src/schema/index");
		const loaded = loadDocument({
			...base,
			queries: {
				q: { filters: { id: "f", member: "s.status", op: "equals", variable: "status" } },
			},
		});
		expect(loaded).toEqual({
			ok: false,
			issues: [
				{
					code: "DOCUMENT_INVALID",
					message: VARIABLE_LEAF_GONE,
					path: ["queries", "q", "filters"],
				},
			],
		});
	});
});
