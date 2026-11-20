import { describe, expect, it } from "vitest";
import { z } from "zod";
import { coreEndpoints } from "../src/endpoints/index";
import { DashboardDocumentError, deriveDashboards } from "../src/index";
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
		expect(() =>
			deriveDashboards({ ...options, itemLinks: { task: "tasks/{id}" } } as never),
		).toThrow(/a link starts with "\/" or a scheme/u);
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
