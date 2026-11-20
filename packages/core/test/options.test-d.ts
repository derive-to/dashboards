import { assertType, describe, expectTypeOf, it } from "vitest";
import {
	type ComparisonFields,
	type CreateDash,
	createDashEndpoint,
	type DashPlugin,
	type DisplayOf,
	defineErrorCodes,
} from "../src/index";
import { deriveModel } from "./fixtures/derive-model";

declare const deriveDashboards: CreateDash;

const variables = {
	id: "variables",
	version: "0.0.0",
	endpoints: {
		set: createDashEndpoint("/variables/set", {
			method: "POST",
			access: { kind: "signed_in" },
			parse: (input) => input as { name: string; values: string[] },
			handler: ({ body }) => ({ saved: body.name }),
		}),
	},
	$ERROR_CODES: defineErrorCodes({ VARIABLE_UNKNOWN: "There is no variable with that name." }),
} as const satisfies DashPlugin;

const sharing = { id: "sharing", version: "0.0.0" } as const satisfies DashPlugin;

const base = {
	model: deriveModel,
	connections: {
		main: {
			id: "main",
			dialect: { name: "postgres" },
			session: () => Promise.reject(new Error("unused")),
		} as never,
	},
	viewer: () => null,
	access: { can: () => true },
};

describe("options and what is inferred from them", () => {
	it("exposes a plugin's endpoints under its id, with the exact body", () => {
		const dash = deriveDashboards({ ...base, plugins: [sharing, variables] });
		// A plugin's endpoint is a server-side call under its id, its body exactly the endpoint's.
		expectTypeOf(dash.api.variables.set).parameter(0).toHaveProperty("body").toEqualTypeOf<{
			name: string;
			values: string[];
		}>();
		expectTypeOf<keyof typeof dash.$Infer.Endpoints>().toEqualTypeOf<"/variables/set">();
		assertType<"VARIABLE_UNKNOWN">(dash.$ERROR_CODES.VARIABLE_UNKNOWN.code);
		assertType<"QUERY_INVALID">(dash.$ERROR_CODES.QUERY_INVALID.code);
	});

	it("has no endpoints for a plugin that is not installed", () => {
		const dash = deriveDashboards({ ...base, plugins: [sharing] });
		// @ts-expect-error variables() is not in the tuple
		assertType<unknown>(dash.api.variables);
	});

	it("infers member ids from the model in the options", () => {
		const dash = deriveDashboards({ ...base, plugins: [] });
		assertType<typeof dash.$Infer.Member>("job.spend");
		// @ts-expect-error not a member of the model
		assertType<typeof dash.$Infer.Member>("job.spned");
	});

	it("does not compile when two plugins share an id", () => {
		// @ts-expect-error two plugins with the id "sharing"
		assertType<unknown>(deriveDashboards({ ...base, plugins: [sharing, sharing] }));
	});

	it("requires an access rule on every endpoint and a can function in the options", () => {
		// @ts-expect-error an endpoint must declare its access
		const open = createDashEndpoint("/x", { method: "GET", parse: (i) => i, handler: () => 1 });
		assertType<unknown>(open);
		// @ts-expect-error access.can is required
		assertType<unknown>(deriveDashboards({ ...base, access: {} }));
	});
});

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
