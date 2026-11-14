import { createDashEndpoint, type DashPlugin } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { deriveDashboards, HttpError } from "../src/index";
import { fixtureOptions } from "./fixture";

const seen: string[] = [];
const notes = {
	id: "notes",
	version: "0.0.0",
	endpoints: {
		add: createDashEndpoint("/notes/add", {
			method: "POST",
			access: { kind: "signed_in" },
			parse: (input) => {
				if (typeof input !== "object" || input === null || !("text" in input))
					throw new HttpError(400, "QUERY_INVALID", "A note needs text.");
				return { text: String(input.text) };
			},
			handler: ({ body }) => ({ saved: body.text }),
		}),
	},
	hooks: {
		before: [
			{
				matcher: (path: string) => path.startsWith("/notes"),
				handler: ({ principal }) => {
					seen.push(principal?.channel === "user" ? principal.viewer.id : "nobody");
				},
			},
		],
	},
} as const satisfies DashPlugin;

const dash = deriveDashboards({
	...fixtureOptions().options,
	plugins: [notes],
});

describe("server-side calls", () => {
	it("run the library's endpoint as the viewer the headers name, and answer with the value", async () => {
		const got = await dash.api.getDashboard({
			body: { dashboardId: "default:tasks" },
			headers: { "x-viewer": "member" },
		});
		expect(got).toMatchObject({ id: "default:tasks", version: 0, can: { manage: true } });
		const list = await dash.api.listDashboards({ headers: { "x-viewer": "member" } });
		expect(list.dashboards.map((d) => d.id)).toEqual(["default:tasks"]);
	});

	it("go through the same access checks: a refusal throws its code", async () => {
		await expect(
			dash.api.getDashboard({ body: { dashboardId: "default:tasks" }, headers: {} }),
		).rejects.toMatchObject({ status: 401, code: "UNAUTHORIZED" });
		await expect(
			dash.api.queryRun({
				body: {
					query: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "m1", measure: "task.count" }],
						dimensions: [{ id: "d1", member: "task.status" }],
					},
				},
				// May not read task.status.
				headers: { "x-viewer": "narrow" },
			}),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
	});

	it("call a plugin's endpoint under its id, through its hooks", async () => {
		const saved = await dash.api.notes.add({
			body: { text: "hi" },
			headers: { "x-viewer": "admin" },
		});
		expect(saved).toEqual({ saved: "hi" });
		expect(seen).toEqual(["u1"]);
	});

	it("refuse to start a plugin named like one of the library's calls", () => {
		const meta = { id: "meta", version: "0.0.0" } as const satisfies DashPlugin;
		expect(() =>
			deriveDashboards({
				...fixtureOptions().options,
				plugins: [meta],
			}),
		).toThrow(/"meta" is a name the library uses/u);
	});

	it("runs on the incoming request: its URL and headers reach the host's own functions", async () => {
		const urls: string[] = [];
		const options = fixtureOptions().options;
		const byUrl = deriveDashboards({
			drill: true,
			...options,
			viewer: (request: Request) => {
				urls.push(new URL(request.url).host);
				return options.viewer(request);
			},
		});
		const incoming = new Request("https://acme.example.com/app", {
			headers: { "x-viewer": "member" },
		});
		await byUrl.api.listDashboards({ request: incoming });
		expect(urls).toEqual(["acme.example.com"]);
	});
});
