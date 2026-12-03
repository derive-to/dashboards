import type { Resource, Verb, Viewer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { AccessOptionError, deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";

/**
 * `access.everyRead`. Without it a dashboard's own tiles run under `view` on the dashboard, as
 * they always have: whoever may open a dashboard sees all of it. With it, the host's `can` is
 * asked about each source and member for the person reading, on every read by reference. The
 * law that nothing of a refused column gets through is `column-access.laws.test.ts`; these are
 * the cases a host meets first.
 *
 * The fixture's `narrow` viewer may view the dashboard and not the member `task.status`.
 */
const D = "default:tasks";
const tile = { dashboardId: D, widgetId: "byStatus" };

/** A server with the option as given, and every member question its host was asked. */
function serverWith(everyRead: boolean | undefined) {
	const { options } = fixtureOptions();
	const asked: string[] = [];
	const dash = deriveDashboards({
		...options,
		access: {
			can: (viewer: Viewer, verb: Verb, resource: Resource) => {
				if (resource.kind === "member") asked.push(resource.id);
				return options.access.can(viewer, verb, resource);
			},
			...(everyRead === undefined ? {} : { everyRead }),
		},
	});
	return { handler: dash.handler, asked };
}

describe.each([
	["left out", undefined],
	["false", false],
])("with everyRead %s", (_said, everyRead) => {
	const server = serverWith(everyRead);
	const ask = (path: string, body: unknown) => call(path, "narrow", body, server);

	it("a dashboard's tile answers whoever may view the dashboard, and the host is not asked about its members", async () => {
		const answered = await ask("/dashboards/tile", tile);
		expect(answered.status).toBe(200);
		expect(answered.body.rows).toHaveLength(2);
		expect((await ask("/dashboards/records", tile)).status).toBe(200);
		expect(
			(await ask("/dashboards/control-values", { dashboardId: D, controlId: "status" })).status,
		).toBe(200);
		expect(server.asked).toEqual([]);
	});

	it("a free query is still asked member by member", async () => {
		const query = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [{ id: "d1", member: "task.status" }],
		};
		expect((await ask("/query/run", { query })).body.error?.code).toBe("FORBIDDEN");
	});
});

describe("with everyRead true", () => {
	const server = serverWith(true);
	const ask = (path: string, who: string, body: unknown) => call(path, who, body, server);

	it("a tile that reads a member the reader may not read is refused, naming the member", async () => {
		const refused = await ask("/dashboards/tile", "narrow", tile);
		expect(refused.status).toBe(403);
		expect(refused.body.error).toMatchObject({
			code: "FORBIDDEN",
			message: 'You cannot read the member "task.status".',
		});
	});

	it("refuses that tile alone in a stream: its own error, and the page still answers", async () => {
		const stream = await ask("/dashboards/tiles", "narrow", {
			dashboardId: D,
			tiles: [{ widgetId: "byStatus" }],
		});
		expect(stream.status).toBe(200);
		expect(stream.body.results[0]?.error?.code).toBe("FORBIDDEN");
	});

	it("refuses the rows behind it, its filter's list, and a tile narrowed by that filter", async () => {
		expect((await ask("/dashboards/records", "narrow", tile)).status).toBe(403);
		const list = await ask("/dashboards/control-values", "narrow", {
			dashboardId: D,
			controlId: "status",
		});
		expect(list.status).toBe(403);
	});

	it("answers a reader the host allows, and asks about each member once in a request", async () => {
		server.asked.length = 0;
		const stream = await ask("/dashboards/tiles", "admin", {
			dashboardId: D,
			tiles: [{ widgetId: "byStatus" }, { widgetId: "byStatus" }],
		});
		expect(stream.body.results.map((r) => r.error)).toEqual([undefined, undefined]);
		// What the tiles read, and the field their rows are ordered by: whether a tile's Records
		// open for this reader is said with its answer.
		expect(server.asked.toSorted()).toEqual(["task.count", "task.createdAt", "task.status"]);
	});
});

describe("an everyRead that is not true or false", () => {
	it("stops the server at start, naming the option", () => {
		const { options } = fixtureOptions();
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a host's value of the wrong type, as JavaScript allows
		const access = { ...options.access, everyRead: "yes" as unknown as boolean };
		const start = () => deriveDashboards({ ...options, access });
		expect(start).toThrow(AccessOptionError);
		expect(start).toThrow(
			expect.objectContaining({ code: "ACCESS_INVALID", option: "access.everyRead" }),
		);
	});
});
