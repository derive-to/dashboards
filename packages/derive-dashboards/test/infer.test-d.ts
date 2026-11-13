import { createDashEndpoint, type DashPlugin, defineErrorCodes } from "@derive-dashboards/core";
import { assertType, describe, expectTypeOf, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { fixtureOptions } from "./fixture";

const variables = {
	id: "variables",
	version: "0.0.0",
	endpoints: {
		set: createDashEndpoint("/variables/set", {
			method: "POST",
			access: { kind: "signed_in" },
			parse: (input) => input as { name: string },
			handler: ({ body }) => ({ saved: body.name }),
		}),
	},
	$ERROR_CODES: defineErrorCodes({ VARIABLE_UNKNOWN: "There is no variable with that name." }),
} as const satisfies DashPlugin;

const { options } = fixtureOptions();

describe("deriveDashboards is typed from its options", () => {
	it("types a plugin's endpoints and error codes, and the model's members", () => {
		const dash = deriveDashboards({ ...options, plugins: [variables] });
		expectTypeOf(dash.api.variables.set.path).toEqualTypeOf<"/variables/set">();
		// A typed client reaches the plugin's endpoint, and the library's own, by path.
		expectTypeOf<keyof typeof dash.$Infer.Endpoints>().toExtend<string>();
		expectTypeOf<
			(typeof dash.$Infer.Endpoints)["/variables/set"]["path"]
		>().toEqualTypeOf<"/variables/set">();
		expectTypeOf<
			(typeof dash.$Infer.Endpoints)["/dashboards/get"]["method"]
		>().toEqualTypeOf<"POST">();
		assertType<"VARIABLE_UNKNOWN">(dash.$ERROR_CODES.VARIABLE_UNKNOWN.code);
		assertType<typeof dash.$Infer.Member>("task.count");
		// @ts-expect-error not a member of the model
		assertType<typeof dash.$Infer.Member>("task.cuont");
	});

	it("does not compile with two plugins of one id", () => {
		// @ts-expect-error two plugins with the id "variables"
		assertType<unknown>(deriveDashboards({ ...options, plugins: [variables, variables] }));
	});
});
