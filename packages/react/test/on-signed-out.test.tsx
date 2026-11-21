import { CONTRACT_VERSION } from "@derive-to/dashboards-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDashboardsClient } from "../src/index";

afterEach(() => {
	vi.restoreAllMocks();
});

// A host sends a viewer whose session ended to its sign-in page. Since the client asks with
// redirect: "manual", the host's own fetch never sees the 401 it used to act on, so the client
// says so itself: once, when a request finds the viewer turned away in front of the handler.

const listed = { dashboards: [], can: { create: false } };

/** An answer the browser did not follow (`redirect: "manual"`): it says neither where nor why. */
const opaque = () => {
	const response = new Response(null, { status: 200 });
	Object.defineProperty(response, "type", { value: "opaqueredirect" });
	Object.defineProperty(response, "status", { value: 0 });
	Object.defineProperty(response, "ok", { value: false });
	return response;
};

/** The handler's own answer, fingerprinted. */
const own = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json", "dd-contract": CONTRACT_VERSION },
	});

/** A fetch that answers as `session` says: the handler's list, or a cross-origin sign-in redirect. */
function session(state: { ended: boolean }) {
	return (_input: RequestInfo | URL, init?: RequestInit) => {
		if (!state.ended) return Promise.resolve(own(200, listed));
		return init?.redirect === "manual"
			? Promise.resolve(opaque())
			: Promise.reject(new TypeError("Failed to fetch"));
	};
}

/** A redirect whose follow-up was stopped. */
const stoppedBehindRedirect = (_input: RequestInfo | URL, init?: RequestInit) =>
	init?.redirect === "manual"
		? Promise.resolve(opaque())
		: Promise.reject(new DOMException("The operation was aborted.", "AbortError"));

const failureOf = (promise: Promise<unknown>) => promise.catch((error: unknown) => error);

/** A sign-in page the browser was redirected to from wherever it asked. */
function signInPage() {
	const page = new Response("<html>Sign in</html>", { headers: { "content-type": "text/html" } });
	Object.defineProperty(page, "redirected", { value: true });
	Object.defineProperty(page, "url", { value: "https://app.example/login" });
	return page;
}

describe("onSignedOut", () => {
	it("is called when a request is redirected somewhere the page may not read", async () => {
		const onSignedOut = vi.fn<() => void>();
		const client = createDashboardsClient({ fetch: session({ ended: true }), onSignedOut });
		await expect(client.listDashboards()).rejects.toMatchObject({ code: "NO_HANDLER" });
		expect(onSignedOut).toHaveBeenCalledTimes(1);
	});

	it("is called once for twelve requests turned away together", async () => {
		const onSignedOut = vi.fn<() => void>();
		const client = createDashboardsClient({ fetch: session({ ended: true }), onSignedOut });
		const asked = Array.from({ length: 12 }, () => failureOf(client.listDashboards()));
		for (const failure of await Promise.all(asked))
			expect(failure).toMatchObject({ code: "NO_HANDLER", status: 401 });
		expect(onSignedOut).toHaveBeenCalledTimes(1);
	});

	it("is called again once the handler has answered in between and the viewer is turned away again", async () => {
		const onSignedOut = vi.fn<() => void>();
		const state = { ended: true };
		const client = createDashboardsClient({ fetch: session(state), onSignedOut });
		await failureOf(client.listDashboards());
		await failureOf(client.listDashboards());
		expect(onSignedOut).toHaveBeenCalledTimes(1);
		state.ended = false;
		await expect(client.listDashboards()).resolves.toEqual(listed);
		state.ended = true;
		await failureOf(client.listDashboards());
		expect(onSignedOut).toHaveBeenCalledTimes(2);
	});

	it.each([
		["a sign-in layer's 401", () => new Response("no", { status: 401 })],
		["a sign-in layer's 403", () => new Response("no", { status: 403 })],
		["a sign-in page a redirect led to", () => signInPage()],
	])("is called for %s, with no handler behind it", async (_name, answer) => {
		const onSignedOut = vi.fn<() => void>();
		const client = createDashboardsClient({ fetch: () => Promise.resolve(answer()), onSignedOut });
		await failureOf(client.listDashboards());
		expect(onSignedOut).toHaveBeenCalledTimes(1);
	});

	it("is called for the handler's own 401: the host's viewer found no one signed in", async () => {
		const onSignedOut = vi.fn<() => void>();
		const refusal = { error: { code: "UNAUTHORIZED", message: "Sign in first." } };
		const client = createDashboardsClient({
			fetch: () => Promise.resolve(own(401, refusal)),
			onSignedOut,
		});
		await expect(client.listDashboards()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		expect(onSignedOut).toHaveBeenCalledTimes(1);
	});

	it("is not called for the handler's own 403: the viewer is signed in, and may not see this", async () => {
		const onSignedOut = vi.fn<() => void>();
		const refusal = { error: { code: "FORBIDDEN", message: "Only admins." } };
		const client = createDashboardsClient({
			fetch: () => Promise.resolve(own(403, refusal)),
			onSignedOut,
		});
		await expect(client.listDashboards()).rejects.toMatchObject({ status: 403 });
		expect(onSignedOut).not.toHaveBeenCalled();
	});

	it("is not called for a web page no redirect led to: an app's own page where nothing is mounted", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		// A single-page app answers every unknown path with its index.html and 200. Sending the
		// viewer to sign in for that would loop: sign in, come back, the same page.
		const onSignedOut = vi.fn<() => void>();
		const fallback = () =>
			new Response("<html><div id=root></div></html>", {
				headers: { "content-type": "text/html" },
			});
		const client = createDashboardsClient({
			fetch: () => Promise.resolve(fallback()),
			onSignedOut,
		});
		await failureOf(client.listDashboards());
		expect(onSignedOut).not.toHaveBeenCalled();
	});

	it("is not called for a request that never arrived, with no redirect", async () => {
		const onSignedOut = vi.fn<() => void>();
		const client = createDashboardsClient({
			fetch: () => Promise.reject(new TypeError("Failed to fetch")),
			onSignedOut,
		});
		await expect(client.listDashboards()).rejects.toBeInstanceOf(TypeError);
		expect(onSignedOut).not.toHaveBeenCalled();
	});

	it("is not called for a request that was stopped", async () => {
		const onSignedOut = vi.fn<() => void>();
		const stop = new AbortController();
		stop.abort();
		const client = createDashboardsClient({ fetch: stoppedBehindRedirect, onSignedOut });
		const read = async () => {
			for await (const line of client.tiles(
				{ dashboardId: "d", picks: {}, tiles: [] },
				stop.signal,
			))
				expect(line).toBeUndefined();
		};
		await expect(read()).rejects.toMatchObject({ name: "AbortError" });
		expect(onSignedOut).not.toHaveBeenCalled();
	});

	it("throwing does not replace the request's own failure", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const client = createDashboardsClient({
			fetch: session({ ended: true }),
			onSignedOut: () => {
				throw new Error("the host's own bug");
			},
		});
		await expect(client.listDashboards()).rejects.toMatchObject({
			code: "NO_HANDLER",
			status: 401,
		});
	});
});
