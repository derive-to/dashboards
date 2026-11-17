import { assertType, describe, expectTypeOf, it } from "vitest";
import { fieldsOf } from "../src/model/validate/known-nested";

type Join = { to: string; on: readonly string[]; pick?: string };

describe("the lists of known fields are tied to the types", () => {
	it("takes every field of the type, in any order", () => {
		expectTypeOf(fieldsOf<Join>()(["on", "to", "pick"])).toEqualTypeOf<readonly string[]>();
	});

	it("takes the fields of every variant of a union", () => {
		expectTypeOf(fieldsOf<{ via: string } | { shared: true }>()(["via", "shared"])).toEqualTypeOf<
			readonly string[]
		>();
	});

	it("refuses a list that leaves a field of the type out", () => {
		// @ts-expect-error "pick" is a field of the type and not in the list
		assertType<readonly string[]>(fieldsOf<Join>()(["to", "on"]));
	});

	it("refuses a list with a field the type does not have", () => {
		// @ts-expect-error "through" is not a field of the type
		assertType<readonly string[]>(fieldsOf<Join>()(["to", "on", "pick", "through"]));
	});
});
