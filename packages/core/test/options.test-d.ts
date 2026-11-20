import { assertType, it } from "vitest";
import type { ComparisonFields, DisplayOf } from "../src/index";

it("can restrict comparison fields to the host's dimension names", () => {
	type Fields = ComparisonFields<"offer.coupon" | "offer.plan">;
	assertType<Fields>(["offer.coupon"]);
	assertType<Fields>(["offer.coupon", "offer.plan"]);
	// @ts-expect-error A second grouping cannot repeat the first one.
	assertType<Fields>(["offer.coupon", "offer.coupon"]);
	// @ts-expect-error The host's model has no field by this name.
	assertType<Fields>(["offer.cupon"]);
});

it("can check field names in the whole table display object", () => {
	type Display = DisplayOf<"table", "offer.plan" | "offer.coupon">;
	assertType<Display>({ compact: true, comparisons: { Discount: ["offer.coupon", "offer.plan"] } });
	// @ts-expect-error The model has no dimension called offer.cupon.
	assertType<Display>({ comparisons: { Discount: ["offer.cupon"] } });
	// @ts-expect-error Drilling twice on the same dimension gives no further grouping.
	assertType<Display>({ comparisons: { Discount: ["offer.plan", "offer.plan"] } });
});
