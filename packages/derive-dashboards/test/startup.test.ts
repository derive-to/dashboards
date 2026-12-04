import { describe, expect, it } from "vitest";
import { z } from "zod";
import { coreEndpoints } from "../src/endpoints/index";
import { AccessOptionError, DashboardDocumentError, deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";

/** What a host gets wrong first, named when the server starts; and what an agent builds its tools from. */

describe("starting the server", () => {
	it("refuses a connection that is not one, naming the key and how to make one", () => {
		const { options } = fixtureOptions();
		const [key = "main"] = Object.keys(options.connections);
		const connections = { [key]: { query: () => null } };
		expect(() =>
			deriveDashboards({
				...options,
				connections,
			} as never),
		).toThrow(new RegExp(`connections\\.${key}\` is not a connection.*postgresConnection`, "u"));
	});

	it("refuses an item link to a source the model lacks, or to a column not in its key", () => {
		const { options } = fixtureOptions();
		expect(() => deriveDashboards({ ...options, itemLinks: { taks: "/t/{id}" } } as never)).toThrow(
			/itemLinks names "taks"/u,
		);
		expect(() =>
			deriveDashboards({ ...options, itemLinks: { task: "/t/{key.slug}" } } as never),
		).toThrow(/"slug" is not a column of the source's key/u);
		expect(() =>
			deriveDashboards({ ...options, itemLinks: { task: "/t/{nope}" } } as never),
		).toThrow(/names \{nope\}: a template names \{id\} or \{key.<column>\} only/u);
		for (const template of ["tasks/{id}", "//evil.example/{id}", "https://{id}"])
			expect(() =>
				deriveDashboards({ ...options, itemLinks: { task: template } } as never),
			).toThrow(/a link is a path starting with one "\/" .* or an http\(s\) URL with its host/u);
	});

	it.each([
		["no access", {}, "access"],
		["a null access", { access: null }, "access"],
		["an access without can", { access: {} }, "access.can"],
		["a can that is not a function", { access: { can: true } }, "access.can"],
		[
			"a sensitive that is not a function",
			{ access: { can: () => true, sensitive: "yes" } },
			"access.sensitive",
		],
	])("refuses to start with %s, naming the option", (_name, given, option) => {
		const { access: _access, ...without } = fixtureOptions().options;
		const start = () => deriveDashboards({ ...without, ...given } as never);
		expect(start).toThrow(AccessOptionError);
		expect(start).toThrow(expect.objectContaining({ option }));
	});

	it("checks the layout of a dashboard written with a variable control, which reads without it", () => {
		const { options } = fixtureOptions();
		const [board] = options.dashboards;
		const document = {
			...board?.document,
			controls: [{ id: "v", label: "Var", kind: "variable", variable: "status" }],
			tabs: board?.document.tabs.map((tab) => ({
				...tab,
				layout: [...tab.layout, { widget: "gone", x: 0, y: 9, w: 1, h: 1 }],
			})),
		};
		const start = () =>
			deriveDashboards({ ...options, dashboards: [{ key: "tasks", document }] } as never);
		expect(start).toThrow(/lays out widgets it does not have/u);
	});

	it("refuses a code-defined dashboard whose display option is of the wrong type, naming it", () => {
		const { options } = fixtureOptions();
		const [board] = options.dashboards;
		const byStatus = board?.document.widgets["byStatus"];
		const document = {
			...board?.document,
			widgets: { byStatus: { ...byStatus, display: { colors: "red" } } },
		};
		const start = () =>
			deriveDashboards({ ...options, dashboards: [{ key: "tasks", document }] } as never);
		expect(start).toThrow(DashboardDocumentError);
		expect(start).toThrow(
			expect.objectContaining({
				dashboardKey: "tasks",
				code: "DOCUMENT_INVALID",
				issues: expect.arrayContaining([
					expect.objectContaining({ path: ["widgets", "byStatus", "display", "colors"] }),
				]),
				message: expect.stringMatching(
					/The dashboard "tasks" has display options to fix: widgets\.byStatus\.display\.colors: A bar's colors is a colour for each series label, as text\./u,
				),
			}),
		);
	});

	it("refuses a code-defined dashboard whose filter names a field the model does not have, on any source it names", () => {
		const { options } = fixtureOptions();
		const [board] = options.dashboards;
		const withAlso = (also: readonly string[]) => ({
			...board?.document,
			controls: board?.document.controls.map((control) => ({ ...control, also })),
		});
		const start = (document: unknown) => () =>
			deriveDashboards({ ...options, dashboards: [{ key: "tasks", document }] } as never);
		expect(start(withAlso(["task.nope"]))).toThrow(
			/The dashboard "tasks" has filters to fix: controls\.0\.also\.0: "task\.nope" is not a field of the model\./u,
		);
		// A typo is offered the field it meant: the host wrote the model.
		expect(start(withAlso(["task.statsu"]))).toThrow(
			/controls\.0\.also\.0: "task\.statsu" is not a field of the model\. Did you mean "task\.status"\?/u,
		);
		// What every object inherits is not a field, as a field or as a source.
		for (const inherited of ["task.toString", "task.__proto__", "constructor.status"])
			expect(start(withAlso([inherited]))).toThrow(
				expect.objectContaining({
					code: "DOCUMENT_INVALID",
					issues: [
						expect.objectContaining({ code: "CONTROL_FIELD", path: ["controls", 0, "also", 0] }),
					],
				}),
			);
		// A second field on the source its own field is on would never be used.
		expect(start(withAlso(["task.status"]))).toThrow(
			/controls\.0\.also\.0: "task\.status" is on "task", which "task\.status" already covers/u,
		);
	});

	it("refuses a code-defined dashboard whose table names a value its query does not have, with the names it could be", () => {
		const { options } = fixtureOptions();
		const [board] = options.dashboards;
		const byStatus = board?.document.widgets["byStatus"];
		const document = {
			...board?.document,
			widgets: { byStatus: { ...byStatus, kind: "table", display: { bars: ["nope"] } } },
		};
		expect(() =>
			deriveDashboards({ ...options, dashboards: [{ key: "tasks", document }] } as never),
		).toThrow(
			/The dashboard "tasks" has display options to fix: widgets\.byStatus\.display\.bars: A table's bars names "nope", which is not a value of its query\. Its values are: /u,
		);
	});
});

describe("the agent's schemas", () => {
	it("cover every endpoint that takes a body", async () => {
		const answer = await call("/meta/schemas", "member");
		const listed = Object.keys(
			z.object({ bodies: z.record(z.string(), z.unknown()) }).parse(answer.body).bodies,
		);
		const { options } = fixtureOptions();
		const posts = Object.values(coreEndpoints({ options } as never))
			.filter((e) => e.method === "POST")
			.map((e) => e.path);
		expect(posts.length).toBeGreaterThan(10);
		expect(listed).toEqual(expect.arrayContaining(posts));
	});
});
