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
