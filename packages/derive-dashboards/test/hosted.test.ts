import { describe, expect, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { call, doc, fixtureOptions } from "./fixture";

/**
 * Dashboards a host keeps in its own store: opened by id, their tiles run, and never edited
 * through the library.
 */
function hostedDash(document: unknown = doc) {
	const asked: string[] = [];
	const widgets: (readonly string[] | undefined)[] = [];
	const dash = deriveDashboards({
		...fixtureOptions().options,
		hosted: {
			get: (id, at) => {
				asked.push(`${id}@${JSON.stringify(at.tenant)}`);
				widgets.push(at.widgets);
				return id === "host-1" ? { title: "Host", version: 7, document } : null;
			},
		},
	});
	return { dash, asked, widgets };
}

describe("a hosted dashboard", () => {
	it("opens by id at the host's version, its tiles answering as a stored one's", async () => {
		const { dash, asked } = hostedDash();
		const got = await call(
			"/dashboards/get",
			"admin",
			{ dashboardId: "host-1" },
			{ handler: dash.handler },
		);
		expect(got.status).toBe(200);
		expect(got.body).toMatchObject({ id: "host-1", version: 7 });
		expect(asked).toHaveLength(1);
		const tile = await call(
			"/dashboards/records",
			"admin",
			{ dashboardId: "host-1", widgetId: "byStatus" },
			{ handler: dash.handler },
		);
		expect(tile.status).toBe(200);
	});

	it("names the widgets a tile read runs, and none for the whole dashboard", async () => {
		const { dash, widgets } = hostedDash();
		const get = await call(
			"/dashboards/get",
			"admin",
			{ dashboardId: "host-1" },
			{ handler: dash.handler },
		);
		expect(get.status).toBe(200);
		const records = await call(
			"/dashboards/records",
			"admin",
			{ dashboardId: "host-1", widgetId: "byStatus" },
			{ handler: dash.handler },
		);
		expect(records.status).toBe(200);
		const tile = await call(
			"/dashboards/tile",
			"admin",
			{ dashboardId: "host-1", widgetId: "byStatus" },
			{ handler: dash.handler },
		);
		expect(tile.status).toBe(200);
		const tiles = await call(
			"/dashboards/tiles",
			"admin",
			{
				dashboardId: "host-1",
				tiles: [{ widgetId: "byStatus" }, { widgetId: "byStatus", query: "main" }],
			},
			{ handler: dash.handler },
		);
		expect(tiles.status).toBe(200);
		// A widget asked twice (two of its queries) is named once.
		expect(widgets).toEqual([undefined, ["byStatus"], ["byStatus"], ["byStatus"]]);
	});

	it("is a 404 for an id the host does not keep", async () => {
		const { dash } = hostedDash();
		const got = await call(
			"/dashboards/get",
			"admin",
			{ dashboardId: "nope" },
			{ handler: dash.handler },
		);
		expect(got.status).toBe(404);
	});

	it("refuses a document that does not read, naming why", async () => {
		const { dash } = hostedDash({ specVersion: 1 });
		const got = await call(
			"/dashboards/get",
			"admin",
			{ dashboardId: "host-1" },
			{ handler: dash.handler },
		);
		expect(got.status).toBe(500);
	});
});
