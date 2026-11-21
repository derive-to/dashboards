import { CONTRACT_VERSION } from "@derive-to/dashboards-core";
import { answerSchemas, tileLineSchema } from "@derive-to/dashboards-core/schema";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDashboardsClient, Dashboard, DashboardsProvider } from "../src/index";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

// The most common sign-in layer does not answer 401: it redirects to a sign-in page, which the
// browser follows, so the client gets that page (200, HTML) with no dd-contract header. That is
// a viewer turned away, as a 401 from a sign-in layer is, not a proxy that strips the header.

const schemas = { answers: answerSchemas, tileLine: tileLineSchema };
const listed = { dashboards: [], can: { create: false } };

/** Sets what a Response cannot be made with: where the browser ended, and how it got there. */
function as(response: Response, fields: Record<string, unknown>): Response {
	for (const [name, value] of Object.entries(fields))
		Object.defineProperty(response, name, { value });
	return response;
}

/** A sign-in page at `/login`, which the browser was redirected to from wherever it asked. */
const loginPage = () =>
	as(
		new Response("<html><form>Sign in</form></html>", {
			headers: { "content-type": "text/html; charset=utf-8" },
		}),
		{ redirected: true, url: "https://app.example/login?next=%2Fapi" },
	);

const failureOf = (promise: Promise<unknown>) => promise.catch((error: unknown) => error);

describe("an answer the browser was redirected to, with no dd-contract header", () => {
	it("is a viewer turned away: NO_HANDLER, 401, saying where the request was sent", async () => {
		const client = createDashboardsClient({
			baseURL: "/api/dash",
			fetch: () => Promise.resolve(loginPage()),
		});
		const failure = await failureOf(client.listDashboards());
		expect(failure).toMatchObject({ code: "NO_HANDLER", status: 401 });
		expect(String(failure)).toMatch(
			/request to \/api\/dash\/dashboards\/list was redirected to \/login/u,
		);
		expect(String(failure)).toMatch(/most often a sign-in page/u);
		expect(String(failure)).not.toMatch(/proxy may be removing it/u);
	});

	it("is the same where schemas would check the answer: the page is not read as one", async () => {
		const client = createDashboardsClient({ fetch: () => Promise.resolve(loginPage()), schemas });
		await expect(client.listDashboards()).rejects.toMatchObject({
			code: "NO_HANDLER",
			status: 401,
		});
	});

	it("is the same for the tiles' stream", async () => {
		const client = createDashboardsClient({ fetch: () => Promise.resolve(loginPage()) });
		const read = async () => {
			const lines = [];
			for await (const line of client.tiles({ dashboardId: "d", picks: {}, tiles: [] }))
				lines.push(line);
			return lines;
		};
		await expect(read()).rejects.toMatchObject({ code: "NO_HANDLER", status: 401 });
	});
});

describe("answers beside a redirected sign-in page", () => {
	it("reads the handler's answer behind a redirect (a trailing slash, say) as before", async () => {
		const behind = () =>
			Promise.resolve(
				as(
					new Response(JSON.stringify(listed), {
						headers: { "content-type": "application/json", "dd-contract": CONTRACT_VERSION },
					}),
					{ redirected: true, url: "https://app.example/api/dashboards/dashboards/list/" },
				),
			);
		await expect(createDashboardsClient({ fetch: behind }).listDashboards()).resolves.toEqual(
			listed,
		);
	});

	it("takes a web page answered in the handler's place, not redirected, for a viewer turned away", async () => {
		const page = () =>
			Promise.resolve(
				new Response("<html>Sign in</html>", { headers: { "content-type": "text/html" } }),
			);
		const failure = await failureOf(
			createDashboardsClient({ baseURL: "/api/page", fetch: page }).listDashboards(),
		);
		expect(failure).toMatchObject({ code: "NO_HANDLER", status: 401 });
		expect(String(failure)).toMatch(/\/api\/page\/dashboards\/list was answered with a web page/u);
	});

	it("still reads a JSON answer with no header where schemas check it", async () => {
		const plain = () =>
			Promise.resolve(
				new Response(JSON.stringify(listed), { headers: { "content-type": "application/json" } }),
			);
		await expect(
			createDashboardsClient({ fetch: plain, schemas }).listDashboards(),
		).resolves.toEqual(listed);
	});

	it("takes a redirect fetch did not follow (redirect: manual) for a viewer turned away", async () => {
		const opaque = () =>
			Promise.resolve(
				as(new Response(null, { status: 200 }), {
					type: "opaqueredirect",
					status: 0,
					ok: false,
					url: "https://app.example/api/opaque/dashboards/list",
				}),
			);
		const failure = await failureOf(
			createDashboardsClient({ baseURL: "/api/opaque", fetch: opaque }).listDashboards(),
		);
		expect(failure).toMatchObject({ code: "NO_HANDLER", status: 401 });
		expect(String(failure)).toMatch(/was redirected, and the browser does not say where/u);
	});

	it("takes a redirect a server-side fetch did not follow, by its Location, for one too", async () => {
		const found = () =>
			Promise.resolve(new Response(null, { status: 302, headers: { location: "/sso/start" } }));
		const failure = await failureOf(
			createDashboardsClient({ baseURL: "/api/found", fetch: found }).listDashboards(),
		);
		expect(failure).toMatchObject({ code: "NO_HANDLER", status: 401 });
		expect(String(failure)).toMatch(/redirected to \/sso\/start/u);
	});
});

describe("a dashboard whose requests are redirected to a sign-in page", () => {
	it("tells the viewer to sign in again, offers no Try again, and keeps the advice for the console", async () => {
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		const client = createDashboardsClient({
			baseURL: "/api/board",
			fetch: () => Promise.resolve(loginPage()),
		});
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toContain("This dashboard could not be loaded.");
		expect(alert.textContent).toContain("Your session may have ended. Sign in again, then reload.");
		expect(alert.textContent).not.toMatch(/redirected|dd-contract/u);
		expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
		expect(logged.mock.calls.flat().join(" ")).toContain(
			"/api/board/dashboards/get was redirected to /login",
		);
	});
});
