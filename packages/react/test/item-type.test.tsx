import type { Primitive } from "@derive-to/dashboards-core";
import { describe, expectTypeOf, it } from "vitest";
import type { ItemFor } from "../src/index";

/** A server's type, as `typeof dashboards` gives it: its options, and their model. */
type Server = {
	options: {
		model: {
			sources: {
				order: { key: readonly ["id"] };
				line: { key: readonly ["orderId", "n"] };
			};
		};
	};
};

describe("items typed from the registered server", () => {
	it("narrows an item's key by its source", () => {
		type Order = Extract<ItemFor<Server>, { source: "order" }>;
		type Line = Extract<ItemFor<Server>, { source: "line" }>;
		expectTypeOf<Order["key"]>().toEqualTypeOf<Record<"id", Primitive> | undefined>();
		expectTypeOf<Line["key"]>().toEqualTypeOf<Record<"orderId" | "n", Primitive> | undefined>();
	});
});
