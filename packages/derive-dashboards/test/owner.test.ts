import type { Resource, Viewer } from "@derive-to/dashboards-core";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { createTables, deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";
import { pgliteAdapter } from "./pglite-adapter";

const adapter = pgliteAdapter(new PGlite());
beforeAll(() => createTables(adapter));

/** Everyone views and makes dashboards; only a dashboard's maker edits it. */
const seen: Resource[] = [];
const dash = deriveDashboards({
	...fixtureOptions().options,
	database: adapter,
	access: {
		can: (viewer: Viewer, verb: string, resource: Resource) => {
			if (resource.kind === "dashboard") seen.push(resource);
			if (verb === "view" || resource.kind !== "dashboard") return true;
			return resource.owner?.id === viewer.id;
		},
	},
});
const ask = (path: string, viewer: string, body?: unknown) =>
	call(path, viewer, body, { handler: dash.handler });

describe("the owner, as can receives it", () => {
	it("lets a host write 'people edit what they made' with no table of its own", async () => {
		const made = await ask("/dashboards/new", "admin", { title: "Ada's", requestId: "o1" });
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the draft's id
		const id = (made.body as unknown as { dashboardId: string }).dashboardId;
		await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 0,
			requestId: "o1-p",
			head: 0,
		});
		expect(seen.at(-1)).toEqual({ kind: "dashboard", id, owner: { id: "u1", kind: "user" } });
		expect((await ask("/dashboards/draft/start", "admin", { dashboardId: id })).status).toBe(200);
		expect((await ask("/dashboards/draft/start", "narrow", { dashboardId: id })).status).toBe(403);
		const asOther = await ask("/dashboards/get", "narrow", { dashboardId: id });
		expect(asOther.body).toMatchObject({ can: { edit: false } });
	});

	it("gives a built-in no owner, even once someone's Edit made a stored copy of it", async () => {
		seen.length = 0;
		await ask("/dashboards/get", "member", { dashboardId: "default:tasks" });
		expect(seen[0]).toEqual({ kind: "dashboard", id: "default:tasks" });
		await ask("/dashboards/draft/start", "admin", { dashboardId: "default:tasks" });
		seen.length = 0;
		await ask("/dashboards/get", "member", { dashboardId: "default:tasks" });
		expect(seen[0]).toEqual({ kind: "dashboard", id: "default:tasks" });
	});
});
