import {
	CONTEXT_HEADER,
	CONTEXT_MOST_BYTES,
	CONTRACT_VERSION,
	decodeContext,
} from "@derive-to/dashboards-core";
import { cleanup, render } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDashboardsClient, DashboardsProvider, useDashboards } from "../src/index";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

const listed = { dashboards: [], can: { create: false } };

/** A fetch that answers every request with an empty list, and keeps each request's context. */
function recording() {
	const sent: unknown[] = [];
	const fetch = vi.fn<typeof globalThis.fetch>((_url, init) => {
		const header = new Headers(init?.headers).get(CONTEXT_HEADER);
		sent.push(header === null ? "none" : decodeContext(header));
		return Promise.resolve(
			new Response(JSON.stringify(listed), {
				headers: { "content-type": "application/json", "dd-contract": CONTRACT_VERSION },
			}),
		);
	});
	return { fetch, sent };
}

const failureOf = (promise: Promise<unknown>) => promise.catch((error: unknown) => error);

describe("a client bound to a host's context", () => {
	it("sends it with every request, and none without one", async () => {
		const { fetch, sent } = recording();
		const client = createDashboardsClient({ fetch });
		await client.listDashboards();
		await client.withContext({ region: "eu" }).listDashboards();
		expect(sent).toEqual(["none", { region: "eu" }]);
	});

	it("keys equal content alike, and no context apart from null", () => {
		const client = createDashboardsClient({ fetch: recording().fetch });
		expect(client.withContext({ a: 1, b: 2 }).contextKey).toBe(
			client.withContext({ b: 2, a: 1 }).contextKey,
		);
		expect(client.contextKey).not.toBe(client.withContext(null).contextKey);
		expect(client.withContext({ s: "x".repeat(4000) }).contextKey.length).toBeLessThan(40);
	});

	it("refuses each request before asking when the context is not JSON or too large", async () => {
		const { fetch } = recording();
		const client = createDashboardsClient({ fetch });
		expect(await failureOf(client.withContext({ n: Number.NaN }).listDashboards())).toMatchObject({
			code: "CONTEXT_INVALID",
		});
		expect(
			await failureOf(client.withContext({ s: "x".repeat(CONTEXT_MOST_BYTES) }).listDashboards()),
		).toMatchObject({ code: "CONTEXT_TOO_LARGE" });
		expect(fetch).not.toHaveBeenCalled();
	});

	it("never follows a redirect: what it leads to cannot be held to the context", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(() =>
			Promise.resolve(
				new Response(null, { status: 308, headers: { location: "/api/dashboards/" } }),
			),
		);
		const client = createDashboardsClient({ fetch }).withContext({ region: "eu" });
		expect(await failureOf(client.listDashboards())).toMatchObject({
			code: "NO_HANDLER",
			status: 401,
		});
		expect(fetch).toHaveBeenCalledTimes(1);
	});
});

/** Asks once per client it is given, and counts how often it was mounted. */
function Asker(props: { mounts: { count: number } }) {
	const { client, contextKey } = useDashboards();
	const counted = useRef(false);
	if (!counted.current) {
		counted.current = true;
		props.mounts.count += 1;
	}
	useEffect(() => {
		void client.listDashboards();
	}, [client]);
	return <span>{contextKey}</span>;
}

describe("the provider's context", () => {
	it("asks again under a new context, not for equal content, and remounts nothing", async () => {
		const { fetch, sent } = recording();
		const client = createDashboardsClient({ fetch });
		const mounts = { count: 0 };
		const view = (context: unknown) => (
			<DashboardsProvider client={client} context={context}>
				<Asker mounts={mounts} />
			</DashboardsProvider>
		);
		const { rerender } = render(view({ region: "eu" }));
		rerender(view({ region: "eu" }));
		rerender(view({ region: "us" }));
		await vi.waitFor(() => {
			expect(sent).toEqual([{ region: "eu" }, { region: "us" }]);
		});
		expect(mounts.count).toBe(1);
	});
});
