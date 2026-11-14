import {
	type CoreContract,
	createDashEndpoint,
	type DashEndpoint,
	type DashPlugin,
	defineErrorCodes,
	defineModel,
	type HeadersLike,
	type Viewer,
	type ViewerFor,
} from "@derive-to/dashboards-core";
import { assertType, describe, expectTypeOf, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { addDashboardTools } from "../src/mcp/index";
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
	it("takes an item link template only for a source of the model", () => {
		expectTypeOf(
			deriveDashboards({ ...options, itemLinks: { task: "/tasks/{id}" } }),
		).toHaveProperty("handler");
		// @ts-expect-error A source the model does not have.
		deriveDashboards({ ...options, itemLinks: { notASource: "/x/{id}" } });
	});

	it("types a plugin's endpoints and error codes, and the model's members", () => {
		const dash = deriveDashboards({ ...options, plugins: [variables] });
		// A plugin's endpoint, and the library's own, are server-side calls, typed from the endpoint.
		expectTypeOf(dash.api.variables.set).parameter(0).toEqualTypeOf<{
			body: { name: string };
			headers?: HeadersLike;
			request?: Request;
			viewer?: Viewer;
		}>();
		expectTypeOf(dash.api.variables.set).returns.resolves.toEqualTypeOf<{ saved: string }>();
		expectTypeOf(dash.api.getDashboard).returns.resolves.toHaveProperty("can");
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

/** The server's own endpoints, as a typed client sees them. */
const served = deriveDashboards(options);
type Served = (typeof served)["$Infer"]["Endpoints"];
type AnswerOf<X> = X extends DashEndpoint<string, unknown, infer O> ? Awaited<O> : never;
type BodyIn<X> = X extends DashEndpoint<string, infer B> ? B : never;

/** Each contract path the server does not serve, or serves with another body or answer. */
type Drift = {
	[P in keyof CoreContract]: P extends keyof Served
		? AnswerOf<Served[P]> extends CoreContract[P]["answer"]
			? CoreContract[P]["body"] extends undefined
				? never
				: CoreContract[P]["body"] extends BodyIn<Served[P]>
					? never
					: `${P}: body`
			: `${P}: answer`
		: `${P}: missing`;
}[keyof CoreContract];

describe("the core contract", () => {
	it("is what the server serves: every path, body and answer the client is written from", () => {
		expectTypeOf<Drift>().toBeNever();
	});
});

describe("the viewer is typed from the model's tenant keys", () => {
	const single = defineModel({
		version: 1,
		sources: {
			task: {
				in: "main",
				key: ["id"],
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: {},
			},
		},
	});
	it("requires a value for each key once the model has tenant keys", () => {
		deriveDashboards({ ...options, viewer: () => ({ id: "u1", tenant: { org: "a" } }) });
		// @ts-expect-error the fixture model has the tenant key "org": a viewer without it does not compile
		deriveDashboards({ ...options, viewer: () => ({ id: "u1" }) });
		expectTypeOf<ViewerFor<typeof options.model>["tenant"]>().toEqualTypeOf<
			Record<string, string> & Record<"org", string>
		>();
	});
	it("leaves the tenant out for a model of one tenant", () => {
		deriveDashboards({ ...options, model: single, viewer: () => ({ id: "u1" }) });
		expectTypeOf<ViewerFor<typeof single>>().toEqualTypeOf<Viewer>();
	});
});

describe("the MCP tools' viewer is typed from the server's model", () => {
	const server = { registerTool: () => null };
	it("requires each tenant key, as deriveDashboards does", () => {
		const dash = deriveDashboards(options);
		addDashboardTools(server, dash, { viewer: () => ({ id: "u1", tenant: { org: "a" } }) });
		// @ts-expect-error the fixture model has the tenant key "org"
		addDashboardTools(server, dash, { viewer: () => ({ id: "u1" }) });
		expectTypeOf(addDashboardTools<typeof dash>)
			.parameter(2)
			.toHaveProperty("viewer");
	});
});
