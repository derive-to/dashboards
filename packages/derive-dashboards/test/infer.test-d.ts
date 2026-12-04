import {
	type CodeDashboard,
	type CoreContract,
	createDashEndpoint,
	type DashEndpoint,
	type DashPlugin,
	defineContext,
	defineDashboard,
	defineErrorCodes,
	defineModel,
	type HeadersLike,
	type LibraryWidgetKind,
	type StandardSchemaV1,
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

describe("a host's context types every callback that reads it", () => {
	type Picks = { region?: string };
	const schema = {} as StandardSchemaV1<Picks, Picks>;

	it("is what resolve returns, through defineContext", () => {
		deriveDashboards({
			...options,
			context: defineContext({ schema, resolve: (picks) => ({ ...picks, saved: 1 }) }),
			compose: {
				required: ({ context }) => {
					expectTypeOf(context).toEqualTypeOf<{ region?: string; saved: number }>();
					return [];
				},
			},
			access: {
				can: (_viewer, _verb, _resource, at) => {
					expectTypeOf(at?.context).toEqualTypeOf<{ region?: string; saved: number } | undefined>();
					return true;
				},
			},
			database: (_request, { context }) => {
				expectTypeOf(context).toEqualTypeOf<{ region?: string; saved: number }>();
				return undefined as never;
			},
			time: {
				weekStart: ({ context }) => {
					expectTypeOf(context).toEqualTypeOf<{ region?: string; saved: number }>();
					return 1;
				},
			},
		});
	});

	it("is the schema's output without resolve, and the client's context is its input", () => {
		const dash = deriveDashboards({
			...options,
			context: defineContext({ schema }),
			hosted: {
				get: (_id, { context }) => {
					expectTypeOf(context).toEqualTypeOf<Picks>();
					return null;
				},
			},
		});
		expectTypeOf<(typeof dash.$Infer)["Context"]>().toEqualTypeOf<Picks>();
		expectTypeOf<NonNullable<Parameters<typeof dash.api.queryRun>[0]>["context"]>().toEqualTypeOf<
			Picks | undefined
		>();
	});
});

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
			// A server that takes no context takes none from a server call either.
			context?: never;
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
		// The library's own codes ride beside each plugin's, typed.
		assertType<"QUERY_INVALID">(dash.$ERROR_CODES.QUERY_INVALID.code);
		assertType<typeof dash.$Infer.Member>("task.count");
		// @ts-expect-error not a member of the model
		assertType<typeof dash.$Infer.Member>("task.cuont");
	});

	it("does not compile with two plugins of one id", () => {
		// @ts-expect-error two plugins with the id "variables"
		assertType<unknown>(deriveDashboards({ ...options, plugins: [variables, variables] }));
	});

	it("has no endpoints for a plugin that is not installed", () => {
		const sharing = { id: "sharing", version: "0.0.0" } as const satisfies DashPlugin;
		const dash = deriveDashboards({ ...options, plugins: [sharing] });
		// @ts-expect-error variables is not among the plugins
		assertType<unknown>(dash.api.variables);
	});

	it("requires an access rule on every endpoint and a can function in the options", () => {
		// @ts-expect-error an endpoint must declare its access
		const open = createDashEndpoint("/x", { method: "GET", parse: (i) => i, handler: () => 1 });
		assertType<unknown>(open);
		// @ts-expect-error access.can is required
		assertType<unknown>(deriveDashboards({ ...options, access: {} }));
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

describe("the options are exactly DashOptions", () => {
	const secret = "s".repeat(44);
	it("does not compile a misspelt option", () => {
		// @ts-expect-error `secrt` is not an option (`secret` is)
		deriveDashboards({ ...options, secrt: secret });
		// @ts-expect-error `dashbaords` is not an option (`dashboards` is)
		deriveDashboards({ ...options, dashbaords: [] });
		expectTypeOf(deriveDashboards({ ...options, secret })).toHaveProperty("handler");
	});

	it("names its connections by the model's `in`", () => {
		const { main } = options.connections;
		// @ts-expect-error `mian` is not a connection the model reads (`main` is)
		deriveDashboards({ ...options, connections: { mian: main } });
		expectTypeOf(deriveDashboards({ ...options, connections: { main } })).toHaveProperty("handler");
	});
});

describe("code dashboards are typed from the model", () => {
	const model = options.model;
	const base = {
		specVersion: 1,
		meta: { title: "T" },
		tabs: [{ id: "main", title: "Main", layout: [] }],
		controls: [],
		scope: { bySource: {} },
	} as const;
	const count = [{ id: "n", measure: "task.count" }] as const;
	const day = { last: 7, unit: "day", includeCurrent: true } as const;
	const main = {
		kind: "aggregate",
		source: "task",
		measures: count,
		dimensions: [{ id: "s", member: "task.status" }],
		time: { dimension: "task.createdAt", grain: "day", range: day },
	} as const;
	const control = {
		id: "s",
		label: "Status",
		kind: "filter",
		member: "task.status",
		ops: ["equals"],
		multi: false,
	} as const;

	it("takes the model's sources, members and the library's kinds", () => {
		const widgets = { n: { kind: "number", title: "N", queries: { main } } } as const;
		const document = defineDashboard(model, { ...base, controls: [control], widgets });
		deriveDashboards({ ...options, dashboards: [{ key: "tasks", document }] });
		expectTypeOf(document.widgets["n"]?.kind).toEqualTypeOf<LibraryWidgetKind | undefined>();
	});

	it("does not compile a misspelt kind, source or member", () => {
		const kind = { w: { kind: "nmber", title: "W", queries: {} } } as const;
		const taks = { kind: "aggregate", source: "taks", measures: count } as const;
		const source = { w: { kind: "bar", title: "W", queries: { main: taks } } } as const;
		const cuont = [{ id: "n", measure: "task.cuont" }] as const;
		const member = {
			w: { kind: "bar", title: "W", queries: { main: { ...main, measures: cuont } } },
		} as const;
		const asMeasure = [{ id: "n", measure: "task.status" }] as const;
		const dimension = {
			w: { kind: "bar", title: "W", queries: { main: { ...main, measures: asMeasure } } },
		} as const;
		const filter = { ...control, member: "task.statsu" } as const;
		// @ts-expect-error "nmber" is no widget kind
		defineDashboard(model, { ...base, widgets: kind });
		// @ts-expect-error "taks" is not a source of the model
		defineDashboard(model, { ...base, widgets: source });
		// @ts-expect-error "task.cuont" is not a measure of task
		defineDashboard(model, { ...base, widgets: member });
		// @ts-expect-error a dimension named as a measure
		const typed: CodeDashboard<typeof model>["document"] = { ...base, widgets: dimension };
		// @ts-expect-error a filter control on a dimension the model lacks
		defineDashboard(model, { ...base, controls: [filter], widgets: {} });
		const inPlace = [{ key: "t", document: { ...base, widgets: kind } }] as const;
		// @ts-expect-error a document not typed as the wide `Doc` is typed by the model too
		deriveDashboards({ ...options, dashboards: inPlace });
		expectTypeOf(typed).toEqualTypeOf<CodeDashboard<typeof model>["document"]>();
	});

	it("takes a document of only its title and widgets, a relative range without includeCurrent", () => {
		const { includeCurrent: _current, ...week } = day;
		const query = { ...main, time: { ...main.time, range: week } } as const;
		const widgets = { n: { kind: "number", title: "N", queries: { main: query } } } as const;
		const document = defineDashboard(model, { meta: { title: "T" }, widgets });
		deriveDashboards({ ...options, dashboards: [{ key: "one", document }] });
		expectTypeOf(document.widgets["n"]?.kind).toEqualTypeOf<LibraryWidgetKind | undefined>();
	});

	it("takes a date range control's presets and bounds without includeCurrent, as a query's range", () => {
		const period = {
			id: "range",
			label: "Period",
			kind: "date_range",
			presets: [
				{ last: 7, unit: "day" },
				{ last: 1, unit: "quarter", includeCurrent: true },
			],
			min: { last: 2, unit: "year" },
		} as const;
		const document = defineDashboard(model, { ...base, controls: [period], widgets: {} });
		expectTypeOf(document).toHaveProperty("controls");
	});

	it("does not compile a misspelt lock member, a time that is not a time, or a layout entry for no widget", () => {
		const lock = <const T extends string>(member: T) =>
			[{ id: "L", on: "task", filter: { id: "f", member, op: "equals", values: ["o"] } }] as const;
		const widgets = { n: { kind: "number", title: "N", queries: { main } } } as const;
		const tabs = <const W extends string>(widget: W) =>
			[{ id: "t", title: "T", layout: [{ widget, x: 0, y: 0, w: 6, h: 4 }] }] as const;
		const scope = { bySource: {}, lock: lock("task.status") } as const;
		const typed = defineDashboard(model, { ...base, widgets, scope, tabs: tabs("n") });
		expectTypeOf(typed).toHaveProperty("scope");
		const misspelt = { bySource: {}, lock: lock("task.statsu") } as const;
		// @ts-expect-error "task.statsu" is not a member of the lock's source
		defineDashboard(model, { ...base, widgets, scope: misspelt });
		const byStatus = { ...main, time: { ...main.time, dimension: "task.status" } } as const;
		const untimed = { n: { ...widgets.n, queries: { main: byStatus } } } as const;
		// @ts-expect-error "task.status" is not a time dimension
		defineDashboard(model, { ...base, widgets: untimed });
		// @ts-expect-error "m" is not a widget of the document
		defineDashboard(model, { ...base, widgets, tabs: tabs("m") });
		const inPlace = [{ key: "t", document: { ...base, widgets, tabs: tabs("m") } }] as const;
		// @ts-expect-error a document written in place is laid out by its own widgets too
		deriveDashboards({ ...options, dashboards: inPlace });
	});

	it("takes in a filter's `also` only fields holding the same type of value as its own", () => {
		const plans = defineModel({
			version: 1,
			sources: {
				customer: {
					in: "main",
					key: ["id"],
					measures: { count: { kind: "count", merge: "sum" } },
					dimensions: {
						plan: { kind: "string", column: "plan", collation: "binary" },
						seats: { kind: "number", column: "seats" },
					},
				},
				invoice: {
					in: "main",
					key: ["id"],
					joins: {
						customer: { to: "customer", on: [["customer_id", "id"]], relationship: "many_to_one" },
					},
					measures: { count: { kind: "count", merge: "sum" } },
					dimensions: {
						plan: { kind: "ref", join: "customer", label: "plan" },
						band: { kind: "bucket", of: "total", edges: [100], labels: ["small", "large"] },
						lower: {
							kind: "expr",
							expr: { fn: "lower_fold", args: [{ col: "p" }] },
							type: "string",
						},
						seats: { kind: "number", column: "seats" },
					},
				},
			},
		});
		const filter = {
			id: "p",
			label: "Plan",
			kind: "filter",
			ops: ["equals"],
			multi: false,
		} as const;
		const doc = <const C>(one: C) => ({ meta: { title: "T" }, widgets: {}, controls: [one] });
		const joined = defineDashboard(
			plans,
			doc({ ...filter, member: "customer.plan", also: ["invoice.plan"] }),
		);
		expectTypeOf(joined).toHaveProperty("controls");
		defineDashboard(plans, doc({ ...filter, member: "customer.plan", also: ["invoice.band"] }));
		defineDashboard(plans, doc({ ...filter, member: "customer.plan", also: ["invoice.lower"] }));
		defineDashboard(plans, doc({ ...filter, member: "customer.seats", also: ["invoice.seats"] }));
		// A field one join away is typed as the source's own are.
		defineDashboard(
			plans,
			doc({ ...filter, member: "customer.plan", also: ["invoice.customer.plan"] }),
		);
		// @ts-expect-error "invoice.seats" holds numbers, and "customer.plan" text
		defineDashboard(plans, doc({ ...filter, member: "customer.plan", also: ["invoice.seats"] }));
		const seats = doc({ ...filter, member: "invoice.plan", also: ["invoice.customer.seats"] });
		// @ts-expect-error "invoice.customer.seats" holds numbers, and "invoice.plan" text
		defineDashboard(plans, seats);
		// @ts-expect-error "invoice.plann" is not a dimension of the model
		defineDashboard(plans, doc({ ...filter, member: "customer.plan", also: ["invoice.plann"] }));
	});

	it("types a built-in kind's display options, and leaves a host's own kind's free", () => {
		const bar = defineDashboard(model, {
			...base,
			widgets: { b: { kind: "bar", title: "B", display: { against: "n" }, queries: { main } } },
		});
		defineDashboard(model, {
			...base,
			// @ts-expect-error a bar has no option `agaist` (`against` is)
			widgets: { b: { kind: "bar", title: "B", display: { agaist: "n" }, queries: { main } } },
		});
		const gauge = defineDashboard(
			model,
			{
				...base,
				widgets: { g: { kind: "gauge", title: "G", display: { needle: "n" }, queries: {} } },
			},
			{ widgetKinds: ["gauge"] },
		);
		defineDashboard(model, {
			...base,
			// @ts-expect-error a kind of your own compiles only once `widgetKinds` names it
			widgets: { g: { kind: "gauge", title: "G", queries: {} } },
		});
		expectTypeOf(bar).toHaveProperty("widgets");
		expectTypeOf(gauge).toHaveProperty("widgets");
	});

	it("takes a host's own kind once widgetKinds names it", () => {
		const widgets = { g: { kind: "gauge", title: "G", queries: {} } } as const;
		const document = defineDashboard(model, { ...base, widgets }, { widgetKinds: ["gauge"] });
		const withGauge = deriveDashboards({
			...options,
			widgetKinds: ["gauge"],
			dashboards: [{ key: "g", document }],
		});
		expectTypeOf(withGauge).toHaveProperty("handler");
		expectTypeOf(document.widgets["g"]?.kind).toEqualTypeOf<
			LibraryWidgetKind | "gauge" | undefined
		>();
		// @ts-expect-error "gauge" is drawn by no renderer the server knows of
		deriveDashboards({ ...options, dashboards: [{ key: "g", document }] });
	});
});
