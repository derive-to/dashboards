import type { DashboardListResponse, DashboardResponse } from "derive-dashboards/core";
import { createDashboardsClient } from "derive-dashboards/react";
import { describe, expectTypeOf, it } from "vitest";
import type { acmeDashboards } from "../src/app.ts";

/** The client typed from Acme's own server, as a host writes it. */
const client = createDashboardsClient<ReturnType<typeof acmeDashboards>>();

describe("a client typed from the server", () => {
	it("takes each endpoint's body and gives its answer, by path", () => {
		const get = () => client.call("/dashboards/get", { dashboardId: "default:overview" });
		expectTypeOf(get).returns.resolves.toHaveProperty("can");
		expectTypeOf(get).returns.resolves.toExtend<DashboardResponse>();
		const list = () => client.call("/dashboards/list");
		expectTypeOf(list).returns.resolves.toExtend<DashboardListResponse>();
		const restore = () =>
			client.call("/dashboards/restore", { dashboardId: "d", version: 1, requestId: "r" });
		expectTypeOf(restore).returns.resolves.toHaveProperty("version");
	});

	it("refuses a missing body, a wrong body, an unknown path and a streamed endpoint", () => {
		// @ts-expect-error a POST needs its body
		const noBody = () => client.call("/dashboards/get");
		// @ts-expect-error the body is checked against the endpoint's own
		const wrongBody = () => client.call("/dashboards/get", { id: "x" });
		// @ts-expect-error no endpoint has this path
		const unknown = () => client.call("/dashboards/nope", {});
		// @ts-expect-error tiles stream: use client.tiles
		const streamed = () => client.call("/dashboards/tiles", { dashboardId: "d", tiles: [] });
		expectTypeOf([noBody, wrongBody, unknown, streamed]).toBeArray();
	});

	it("keeps the named methods to the server's answers", () => {
		type Named = Awaited<ReturnType<typeof client.getDashboard>>;
		type Served = Awaited<ReturnType<typeof client.call<"/dashboards/get">>>;
		expectTypeOf<Served>().toExtend<Named>();
	});

	it("names every method as the server names it: one name per endpoint", () => {
		type Server = ReturnType<typeof acmeDashboards>;
		// The notes methods name the `notes()` plugin's endpoints, which this server does not add.
		// `opened` reads a response the page asked for itself. It, `contextKey` and `withContext`
		// are the client's own, not endpoints.
		type Named = Exclude<
			keyof typeof client,
			"call" | "opened" | "contextKey" | "withContext" | "listNotes" | "saveNote" | "deleteNote"
		>;
		expectTypeOf<Named>().toExtend<keyof Server["api"]>();
	});
});
