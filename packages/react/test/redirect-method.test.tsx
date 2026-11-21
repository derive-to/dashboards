import { CONTRACT_VERSION } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { failureWords } from "../src/failure-words";
import { createDashboardsClient, Dashboard, DashboardsProvider, ENGLISH } from "../src/index";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

// A 301, 302 or 303 redirect turns a POST into a GET, the way nginx, Apache, Django and
// serve-static send a trailing slash. Every endpoint but two is a POST, so behind one of those
// the handler answers its own 404 ("answers POST, not GET"), and the page showed that refusal.

/** Sets what a Response cannot be made with: where the browser ended, and how it got there. */
function as(response: Response, fields: Record<string, unknown>): Response {
	for (const [name, value] of Object.entries(fields))
		Object.defineProperty(response, name, { value });
	return response;
}

const ENDED = "https://app.example/api/dashboards/dashboards/get/";

/** The handler's own answer, reached by following a redirect to the path with a slash. */
const handler = (status: number, body: unknown) =>
	as(
		new Response(JSON.stringify(body), {
			status,
			headers: { "content-type": "application/json", "dd-contract": CONTRACT_VERSION },
		}),
		{ redirected: true, url: ENDED },
	);

/** The handler refusing a GET at a path that answers POST. */
const notGet = () =>
	handler(404, {
		error: { code: "NOT_FOUND", message: "/api/dashboards/dashboards/get/ answers POST, not GET." },
	});

/** A fetch whose first, unfollowed answer is a redirect with `status`, and whose follow is `then`. */
function redirectThen(status: number, then: () => Response) {
	return (_input: RequestInfo | URL, init?: RequestInit) =>
		Promise.resolve(
			init?.redirect === "manual"
				? new Response(null, { status, headers: { location: ENDED } })
				: then(),
		);
}

const failureOf = (promise: Promise<unknown>) => promise.catch((error: unknown) => error);

const listed = { dashboards: [], can: { create: false } };

describe("a POST behind a redirect that turns it into a GET", () => {
	it.each([301, 302, 303])(
		"behind a %i, the handler's 404 is named for whoever set the page up",
		async (status) => {
			vi.spyOn(console, "error").mockImplementation(() => {});
			const client = createDashboardsClient({ fetch: redirectThen(status, notGet) });
			const failure = await failureOf(client.getDashboard("default:acme"));
			expect(failure).toMatchObject({ code: "NO_HANDLER", status: 404 });
			const said = String(failure);
			expect(said).toContain("/api/dashboards/dashboards/get ");
			expect(said).toContain("/api/dashboards/dashboards/get/");
			expect(said).toContain("“/api/dashboards/dashboards/get/ answers POST, not GET.”");
			expect(said).toContain("A 301, 302 or 303 redirect turns a POST into a GET");
			expect(said).toContain(
				"set baseURL to where the handler answers, or redirect with 307 or 308",
			);
			// The page tells the viewer it is not set up, and the advice goes to the console.
			expect(failureWords(failure, ENGLISH)).toBe(ENGLISH.dashboardSetup);
		},
	);

	it("is shown on the page as a page not set up, with the advice on the console", async () => {
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		// Advice is told once a page; a path of its own makes it new here.
		const client = createDashboardsClient({
			baseURL: "/api/board",
			fetch: redirectThen(301, notGet),
		});
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toContain(ENGLISH.dashboardSetup);
		expect(logged.mock.calls.flat().join(" ")).toContain("turns a POST into a GET");
	});
});

describe("a redirect that keeps the request as it was", () => {
	it.each([307, 308])("behind a %i, the handler's answer is read as before", async (status) => {
		const shown = { id: "default:acme", version: 1 };
		const client = createDashboardsClient({
			fetch: redirectThen(status, () => handler(200, shown)),
		});
		await expect(client.getDashboard("default:acme")).resolves.toEqual(shown);
	});

	it("behind a 307, the handler's own 404 stays its own", async () => {
		const missing = () =>
			handler(404, { error: { code: "NOT_FOUND", message: 'There is no dashboard "x".' } });
		const client = createDashboardsClient({ fetch: redirectThen(307, missing) });
		await expect(client.getDashboard("x")).rejects.toMatchObject({
			code: "NOT_FOUND",
			status: 404,
		});
	});

	it("a GET behind a 301 is read as before", async () => {
		const client = createDashboardsClient({ fetch: redirectThen(301, () => handler(200, listed)) });
		await expect(client.listDashboards()).resolves.toEqual(listed);
	});

	it("a GET behind a 301 keeps the handler's own 404", async () => {
		const client = createDashboardsClient({ fetch: redirectThen(301, notGet) });
		await expect(client.listDashboards()).rejects.toMatchObject({
			code: "NOT_FOUND",
			status: 404,
		});
	});
});

describe("a web page answered in the handler's place as XHTML", () => {
	it("is no answer of the handler's, as an HTML page is: a page not set up, where no redirect led to it", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const page = () =>
			Promise.resolve(
				new Response("<html xmlns='http://www.w3.org/1999/xhtml'>App</html>", {
					headers: { "content-type": "application/xhtml+xml; charset=utf-8" },
				}),
			);
		const failure = await failureOf(
			createDashboardsClient({ baseURL: "/api/x", fetch: page }).listDashboards(),
		);
		expect(failure).toMatchObject({ code: "NO_HANDLER", status: 404 });
		expect(String(failure)).toMatch(/\/api\/x\/dashboards\/list was answered with a web page/u);
	});
});

/** The address a fetch was asked for, as text. */
const urlOf = (input: RequestInfo | URL): string =>
	typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

/** The handler's answer to a list of dashboards. */
const listedAnswer = () =>
	new Response(JSON.stringify(listed), {
		headers: { "content-type": "application/json", "dd-contract": CONTRACT_VERSION },
	});

/** A server whose every answer is a 308 to `to`, behind which the handler answers; what it was asked. */
function leadingTo(to: string) {
	const asked: string[] = [];
	const fetch = (input: RequestInfo | URL, init?: RequestInit) => {
		asked.push(urlOf(input));
		return Promise.resolve(
			init?.redirect === "manual"
				? new Response(null, { status: 308, headers: { location: to } })
				: as(listedAnswer(), { redirected: true, url: to }),
		);
	};
	return { asked, fetch };
}

describe("the handler behind a redirect that keeps the method", () => {
	// Each call asked without following, met the redirect, then followed it: three requests where
	// there were two, and a POST's body sent three times, on every call.
	const SLASH = "https://app.example/api/dashboards/dashboards/list/";

	/** A server that redirects the path without a slash to the one with it, where the handler answers. */
	function trailingSlash() {
		const asked: string[] = [];
		const fetch = (input: RequestInfo | URL, init?: RequestInit) => {
			const url = urlOf(input);
			asked.push(`${String(init?.redirect)} ${url}`);
			if (url.endsWith("/")) return Promise.resolve(listedAnswer());
			return Promise.resolve(
				init?.redirect === "manual"
					? new Response(null, { status: 308, headers: { location: SLASH } })
					: as(listedAnswer(), { redirected: true, url: SLASH }),
			);
		};
		return { asked, fetch };
	}

	it("is asked where the redirect led from then on: one request a call, not three", async () => {
		const { asked, fetch } = trailingSlash();
		const client = createDashboardsClient({ baseURL: "https://app.example/api/dashboards", fetch });
		await expect(client.listDashboards()).resolves.toEqual(listed);
		expect(asked).toHaveLength(2);
		await expect(client.listDashboards()).resolves.toEqual(listed);
		expect(asked.slice(2)).toEqual([`manual ${SLASH}`]);
	});

	it("is not asked on another site, though a redirect led there: only where it was asked for", async () => {
		const elsewhere = "https://other.example/api/dashboards/dashboards/list/";
		const { asked, fetch } = leadingTo(elsewhere);
		const client = createDashboardsClient({ baseURL: "https://app.example/api/dashboards", fetch });
		await client.listDashboards();
		await client.listDashboards();
		expect(asked.filter((url) => url === elsewhere)).toEqual([]);
	});
});

describe("a body too large for something in front of the handler", () => {
	it("is said as that, not as a handler that is not mounted", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		// A body parser before the mount (express.json() takes 100 kB) answers 413 itself.
		const tooLarge = () =>
			Promise.resolve(new Response("<html>Payload Too Large</html>", { status: 413 }));
		const failure = await failureOf(
			createDashboardsClient({ fetch: tooLarge }).getDashboard("default:acme"),
		);
		expect(failure).toMatchObject({ code: "NO_HANDLER", status: 413 });
		expect(String(failure)).toMatch(/refused the request .* as too large \(413\)/u);
		expect(String(failure)).toMatch(/a body parser's limit/u);
		expect(String(failure)).not.toMatch(/Mount the handler at that path/u);
	});
});
