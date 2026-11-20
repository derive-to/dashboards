import type { Doc } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { coreEndpoints } from "../src/endpoints/index";
import { AccessOptionError, DashboardDocumentError, deriveDashboards } from "../src/index";
import { call, doc, fixtureOptions } from "./fixture";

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

	it.each([
		["a lock at the root", (d: Doc) => ({ ...d, lock: [] }), /: Unknown key "lock"\./u],
		[
			"scope.locks",
			(d: Doc) => ({ ...d, scope: { bySource: {}, locks: [] } }),
			/scope: Unknown key "locks"\. Did you mean "lock"\?/u,
		],
	])(
		"refuses a code-defined dashboard with %s, naming the key it meant",
		(_name, misplace, says) => {
			const { options } = fixtureOptions();
			const start = () =>
				deriveDashboards({
					...options,
					dashboards: [{ key: "tasks", document: misplace(doc) }],
				} as never);
			expect(start).toThrow(DashboardDocumentError);
			expect(start).toThrow(says);
		},
	);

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

	it("checks a model given without defineModel", () => {
		const { options } = fixtureOptions();
		const sources = { ...options.model.sources, bad: { in: "nowhere" } };
		expect(() =>
			deriveDashboards({
				...options,
				model: { ...options.model, sources },
			} as never),
		).toThrow(/The model is not valid/u);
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
