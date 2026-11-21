import { describe, expect, it, vi } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";
import { call, fixtureOptions } from "./fixture";

const dashboardId = "default:tasks";

describe("a request nobody waits for any more", () => {
	it("answers 499 CANCELLED and logs nothing, so a closed page does not read as a server fault", async () => {
		const onError = vi.fn<(error: unknown) => void>();
		const leaving = new AbortController();
		const { options } = fixtureOptions();
		const dash = deriveDashboards({
			...options,
			onError,
			connections: {
				// A statement still running when the viewer leaves; the driver rejects it on cancel.
				main: postgresConnection({
					run: () =>
						new Promise((_resolve, reject) => {
							leaving.signal.addEventListener("abort", () => {
								reject(new DOMException("The operation was aborted.", "AbortError"));
							});
						}),
				}),
			},
		});
		const answer = dash.handler(
			new Request("http://app.test/api/dashboards/dashboards/tile", {
				method: "POST",
				headers: { "content-type": "application/json", "x-viewer": "admin" },
				body: JSON.stringify({ dashboardId: "default:tasks", widgetId: "byStatus" }),
				signal: leaving.signal,
			}),
		);
		setTimeout(() => {
			leaving.abort();
		}, 20);
		const response = await answer;
		expect(response.status).toBe(499);
		expect(await response.json()).toMatchObject({ error: { code: "CANCELLED" } });
		expect(onError).not.toHaveBeenCalled();
	});
});

describe("the origin guard", () => {
	it("refuses a POST from an untrusted origin, and allows a trusted one", async () => {
		const tile = { dashboardId, widgetId: "byStatus" };
		const refused = await call("/dashboards/tile", "admin", tile, {
			origin: "https://evil.example",
		});
		expect(refused.status).toBe(403);
		expect(JSON.stringify(refused.body)).toContain(
			'add it to deriveDashboards({ trustedOrigins: [\\"https://evil.example\\"] })',
		);
		expect(
			(await call("/dashboards/tile", "admin", tile, { origin: "https://app.example" })).status,
		).toBe(200);
	});
});

describe("a viewer() that returns the wrong shape", () => {
	const wrong: [string, unknown, string][] = [
		["undefined (a forgotten return)", undefined, "viewer() returned undefined"],
		["a bare id", "u1", "viewer() returned a string"],
		["no id", { tenant: { org: "a" } }, "id: The viewer's id is a string."],
		["userId for id", { userId: "u1", tenant: { org: "a" } }, 'Unknown key "userId".'],
		["a numeric id", { id: 1, tenant: { org: "a" } }, "id: The viewer's id is a string."],
		["a numeric tenant value", { id: "u1", tenant: { org: 1 } }, "tenant.org"],
		["a list as a tenant value", { id: "u1", tenant: { org: ["a", "b"] } }, "tenant.org"],
	];
	it.each(wrong)("is refused as VIEWER_INVALID naming the field: %s", async (_, viewer, named) => {
		// A JavaScript host's viewer(), or one typed `any`: nothing in the types holds it.
		const options: unknown = {
			...fixtureOptions().options,
			viewer: () => viewer,
			onError: vi.fn<(error: unknown) => void>(),
		};
		const dash = deriveDashboards(options as Parameters<typeof deriveDashboards>[0]);
		const response = await dash.handler(
			new Request("http://app.test/api/dashboards/dashboards/tile", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ dashboardId, widgetId: "byStatus" }),
			}),
		);
		expect(response.status).toBe(500);
		expect(await response.json()).toMatchObject({
			error: { code: "VIEWER_INVALID", message: expect.stringContaining(named) },
		});
	});
});
