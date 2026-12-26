import { CONTRACT_VERSION } from "@derive-to/dashboards-core";
import { answerSchemas, tileLineSchema } from "@derive-to/dashboards-core/schema";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { failureWords } from "../src/failure-words";
import { createDashboardsClient, Dashboard, DashboardsProvider, ENGLISH } from "../src/index";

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

/** A proxy's own "try again later" page, which a redirect led to. */
const unavailable = () =>
	as(
		new Response("<html>Service unavailable</html>", {
			status: 503,
			headers: { "content-type": "text/html" },
		}),
		{ redirected: true, url: "https://app.example/api/dashboards/" },
	);

/** A fetch that answers a redirect when asked not to follow one, and `behind` when asked to. */
const behindRedirect =
	(behind: () => Response): typeof fetch =>
	(_url, init) =>
		Promise.resolve(
			init?.redirect === "manual"
				? new Response(null, { status: 302, headers: { location: "/api/dashboards/" } })
				: behind(),
		);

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

	it("takes a web page no redirect led to for a page not set up, not a viewer turned away", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		// An app's fallback page (a single-page app answers every unknown path with index.html)
		// is what a host meets before the handler is mounted. Read as signed out, it sent the
		// viewer to sign in for a page that signing in does not change.
		const page = () =>
			Promise.resolve(
				new Response("<html><div id=root></div></html>", {
					headers: { "content-type": "text/html" },
				}),
			);
		const failure = await failureOf(
			createDashboardsClient({ baseURL: "/api/page", fetch: page }).listDashboards(),
		);
		expect(failure).toMatchObject({ code: "NO_HANDLER", status: 404 });
		expect(String(failure)).toMatch(/\/api\/page\/dashboards\/list was answered with a web page/u);
		expect(String(failure)).toMatch(/Mount the handler at that path/u);
		expect(failureWords(failure, ENGLISH)).toBe(ENGLISH.dashboardSetup);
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
			"/api/board/dashboards/open was redirected to /login",
		);
	});
});

// The browser follows a redirect itself unless told not to. A sign-in page on another origin
// (Okta, Auth0, Cloudflare Access) then fails CORS and fetch rejects with a TypeError, which
// reads as a server that cannot be reached and is asked again on a timer. So the client asks
// with `redirect: "manual"`, and follows a redirect only once, to see whose answer is behind it.

/** An answer the browser did not follow (`redirect: "manual"`): it says neither where nor why. */
const opaque = () =>
	as(new Response(null, { status: 200 }), { type: "opaqueredirect", status: 0, ok: false });

/** The handler's own answer, reached through a redirect such as a trailing slash. */
const handlerBehind = () =>
	as(
		new Response(JSON.stringify(listed), {
			headers: { "content-type": "application/json", "dd-contract": CONTRACT_VERSION },
		}),
		{ redirected: true, url: "https://app.example/api/dashboards/dashboards/list/" },
	);

/** A fetch that answers a manual request with `manual` and a followed one with `follow`, counting them. */
function redirecting(manual: () => Promise<Response>, follow: () => Promise<Response>) {
	const asked: (RequestRedirect | undefined)[] = [];
	const fetch = (_input: RequestInfo | URL, init?: RequestInit) => {
		asked.push(init?.redirect);
		return init?.redirect === "manual" ? manual() : follow();
	};
	return { fetch, asked };
}

const abort = () => Promise.reject(new DOMException("The operation was aborted.", "AbortError"));

describe("a redirect, asked for with redirect: manual", () => {
	it("to a sign-in page on the same origin is a viewer turned away", async () => {
		const { fetch, asked } = redirecting(
			() => Promise.resolve(opaque()),
			() => Promise.resolve(loginPage()),
		);
		const failure = await failureOf(createDashboardsClient({ fetch }).listDashboards());
		expect(failure).toMatchObject({ code: "NO_HANDLER", status: 401 });
		expect(String(failure)).toMatch(/redirected to \/login/u);
		expect(asked).toEqual(["manual", "follow"]);
	});

	it("to a sign-in page on another origin, which the browser will not let the page read, is one too", async () => {
		const { fetch } = redirecting(
			() => Promise.resolve(opaque()),
			() => Promise.reject(new TypeError("Failed to fetch")),
		);
		const failure = await failureOf(
			createDashboardsClient({ baseURL: "/api/far", fetch }).listDashboards(),
		);
		expect(failure).toMatchObject({ code: "NO_HANDLER", status: 401 });
		expect(String(failure)).toMatch(/\/api\/far\/dashboards\/list was redirected/u);
		expect(String(failure)).toMatch(/sign-in page on another site/u);
		expect(failureWords(failure, ENGLISH)).toBe(ENGLISH.dashboardSignedOut);
	});

	it("to the handler itself (a trailing slash) is read as its answer, asked twice", async () => {
		const { fetch, asked } = redirecting(
			() => Promise.resolve(opaque()),
			() => Promise.resolve(handlerBehind()),
		);
		await expect(createDashboardsClient({ fetch }).listDashboards()).resolves.toEqual(listed);
		expect(asked).toEqual(["manual", "follow"]);
	});

	it("stays an abort when the request is stopped, during either ask", async () => {
		const stopped = (manual: () => Promise<Response>, follow: () => Promise<Response>) => {
			const client = createDashboardsClient({ fetch: redirecting(manual, follow).fetch });
			const lines = client.tiles(
				{ dashboardId: "d", picks: {}, tiles: [] },
				new AbortController().signal,
			);
			return failureOf(
				(async () => {
					for await (const line of lines) expect(line).toBeUndefined();
				})(),
			);
		};
		const first = await stopped(abort, () => Promise.resolve(handlerBehind()));
		const second = await stopped(() => Promise.resolve(opaque()), abort);
		for (const failure of [first, second]) expect(failure).toMatchObject({ name: "AbortError" });
	});

	it("is not what a request that never arrived is: that still reads as unreachable", async () => {
		const { fetch, asked } = redirecting(
			() => Promise.reject(new TypeError("Failed to fetch")),
			() => Promise.resolve(handlerBehind()),
		);
		const failure = await failureOf(createDashboardsClient({ fetch }).listDashboards());
		expect(failure).toBeInstanceOf(TypeError);
		expect(failureWords(failure, ENGLISH)).toBe(ENGLISH.serverUnreachable);
		expect(asked).toEqual(["manual"]);
	});
});

describe("a web page answered in the handler's place", () => {
	it("with an error status keeps its status and its retry advice: a proxy's 503 page is not a sign-in page", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const page = () =>
			Promise.resolve(
				new Response("<html><form>Sign in</form></html>", {
					status: 503,
					headers: { "content-type": "text/html" },
				}),
			);
		const failure = await failureOf(createDashboardsClient({ fetch: page }).listDashboards());
		expect(failure).toMatchObject({ code: "NO_HANDLER", status: 503 });
		expect(failureWords(failure, ENGLISH)).toBe(ENGLISH.dashboardBusy);
	});

	it("keeps an error status behind a redirect too: a host's own redirect to a proxy's 503 page is an outage, not a session that ended", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const client = createDashboardsClient({ fetch: behindRedirect(unavailable) });
		const failure = await failureOf(client.listDashboards());
		expect(failure).toMatchObject({ code: "NO_HANDLER", status: 503 });
		expect(failureWords(failure, ENGLISH)).toBe(ENGLISH.dashboardBusy);
		const read = async () => {
			const lines = [];
			for await (const line of client.tiles({ dashboardId: "d", picks: {}, tiles: [] }))
				lines.push(line);
			return lines;
		};
		await expect(read()).rejects.toMatchObject({ code: "NO_HANDLER", status: 503 });
	});
});
