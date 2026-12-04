import { CONTEXT_HEADER, CONTRACT_VERSION, decodeContext } from "@derive-to/dashboards-core";
import { cleanup, render, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardList } from "../src/DashboardList";
import { RecordsInPlace } from "../src/drill/RecordsInPlace";
import { useDrill } from "../src/drill/useDrill";
import {
	createDashboardsClient,
	Dashboard,
	type DashboardsClient,
	DashboardsError,
	DashboardsProvider,
} from "../src/index";
import { doc, fakeClient } from "./fake";

// What a change of the host's context does to what is open: lists read again under it, and a
// drill drawn under the last one is never read under the new one.

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

const answer = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json", "dd-contract": CONTRACT_VERSION },
	});

const opened = {
	origin: { kind: "dashboard" as const, dashboardId: "d1", widgetId: "w1", picks: {} },
	execution: "exec-eu",
	path: [],
	view: { by: "items" as const },
};

const drilled = {
	state: opened,
	summary: {
		crumbs: [],
		measure: { id: "m1", label: "Count", value: 1 },
		receipt: { calendar: { timezone: "UTC", weekStart: 1 } },
		can: {
			breakdown: { ok: false },
			trend: { ok: false },
			items: { ok: true },
			comparison: { ok: false },
			explanation: { ok: false },
		},
	},
	view: { by: "items", columns: [], items: [], more: false },
};

/** A server that records the context of each request to `path`, and answers it. */
function serving(path: string, body: unknown) {
	const seen: unknown[] = [];
	const fetch = vi.fn<typeof globalThis.fetch>((url, init) => {
		const href = url instanceof Request ? url.url : url.toString();
		const header = new Headers(init?.headers).get(CONTEXT_HEADER);
		if (href.endsWith(path)) seen.push(header === null ? "none" : decodeContext(header));
		return Promise.resolve(answer(href.endsWith(path) ? body : {}));
	});
	return { client: createDashboardsClient({ fetch }), seen };
}

/** A drill the page holds open until the kit asks it to close. */
function Open() {
	const [state, setState] = useState<typeof opened | undefined>(opened);
	useDrill({
		state,
		onStateChange: (next) => {
			setState(next === undefined ? undefined : opened);
		},
	});
	return <span>{state ? "open" : "closed"}</span>;
}

/** A client per context whose dashboard read under a context with "no" in it is refused. */
function refusing(key: string, asked: string[]): DashboardsClient {
	const base = contextual(key, asked, []);
	return {
		...base,
		withContext: (context) => refusing(JSON.stringify(context), asked),
		getDashboard: (id) =>
			key.includes("no")
				? Promise.reject(
						new DashboardsError(403, { code: "CONTEXT_FORBIDDEN", message: "Not for you." }),
					)
				: base.getDashboard(id),
	};
}

/** A client per context, whose dashboard read under a context with "us" in it waits to be let go. */
function contextual(key: string, asked: string[], waiting: (() => void)[]): DashboardsClient {
	const base = fakeClient([]);
	return {
		...base,
		contextKey: key,
		withContext: (context) => contextual(JSON.stringify(context), asked, waiting),
		getDashboard: (id) =>
			new Promise((resolve) => {
				const read = () => {
					resolve({ id, version: 0, document: doc, can: { edit: false, manage: false } });
				};
				if (key.includes("us")) waiting.push(read);
				else read();
			}),
		async *tiles(request) {
			asked.push(key);
			yield* base.tiles(request);
		},
	};
}

const settle = () =>
	new Promise((resolve) => {
		setTimeout(resolve, 60);
	});

describe("a new context", () => {
	it("lists the dashboards again under it", async () => {
		const { client, seen } = serving("/dashboards/list", {
			dashboards: [],
			can: { create: false },
		});
		const ui = (context: unknown) => (
			<DashboardsProvider client={client} context={context}>
				<DashboardList onOpen={() => {}} />
			</DashboardsProvider>
		);
		const { rerender } = render(ui({ role: "a" }));
		await waitFor(() => {
			expect(seen).toEqual([{ role: "a" }]);
		});
		rerender(ui({ role: "b" }));
		await waitFor(() => {
			expect(seen).toEqual([{ role: "a" }, { role: "b" }]);
		});
	});

	it("closes an open drill without reading it under the new context", async () => {
		const { client, seen } = serving("/dashboards/drill", drilled);
		const ui = (context: unknown) => (
			<DashboardsProvider client={client} context={context}>
				<Open />
			</DashboardsProvider>
		);
		const { rerender, findByText } = render(ui({ region: "eu" }));
		await waitFor(() => {
			expect(seen).toHaveLength(1);
		});
		rerender(ui({ region: "us" }));
		await findByText("closed");
		await settle();
		expect(seen).toEqual([{ region: "eu" }]);
	});

	it("holds a tile's records in place until its new answer, never reading the old ones again", async () => {
		const { client, seen } = serving("/dashboards/drill", drilled);
		const ui = (context: unknown) => (
			<DashboardsProvider client={client} context={context}>
				<RecordsInPlace state={opened} />
			</DashboardsProvider>
		);
		const { rerender, container } = render(ui({ region: "eu" }));
		await waitFor(() => {
			expect(seen).toHaveLength(1);
		});
		rerender(ui({ region: "us" }));
		await settle();
		expect(seen).toEqual([{ region: "eu" }]);
		expect(container.querySelector("[aria-busy='true']")).not.toBeNull();
	});

	it("too large to send is each request's refusal, never a page that fails to draw", async () => {
		const { client, seen } = serving("/dashboards/list", {
			dashboards: [],
			can: { create: false },
		});
		const { findByRole } = render(
			<DashboardsProvider client={client} context={{ s: "x".repeat(7000) }}>
				<DashboardList onOpen={() => {}} />
			</DashboardsProvider>,
		);
		expect(await findByRole("navigation")).not.toBeNull();
		await settle();
		expect(seen).toEqual([]);
	});

	it("asks for no tile under it until the dashboard is read under it", async () => {
		const asked: string[] = [];
		const readUs: (() => void)[] = [];
		const client = contextual("absent", asked, readUs);
		const ui = (context: unknown) => (
			<DashboardsProvider client={client} context={context}>
				<Dashboard id="d1" />
			</DashboardsProvider>
		);
		const { rerender } = render(ui({ region: "eu" }));
		await waitFor(() => {
			expect(asked).toContain('{"region":"eu"}');
		});
		rerender(ui({ region: "us" }));
		await settle();
		expect(asked).not.toContain('{"region":"us"}');
		for (const read of readUs) read();
		await waitFor(() => {
			expect(asked).toContain('{"region":"us"}');
		});
	});

	it("shows a refusal under it, never the last context's dashboard in its place", async () => {
		const asked: string[] = [];
		const client = refusing("absent", asked);
		const ui = (context: unknown) => (
			<DashboardsProvider client={client} context={context}>
				<Dashboard id="d1" />
			</DashboardsProvider>
		);
		const { rerender, container } = render(ui({ region: "eu" }));
		await waitFor(() => {
			expect(container.querySelectorAll(".dd-tile").length).toBeGreaterThan(0);
		});
		rerender(ui({ region: "no" }));
		await waitFor(() => {
			expect(container.querySelectorAll(".dd-tile")).toHaveLength(0);
		});
	});

	it("binds the client once per context, not once per render", () => {
		const client = createDashboardsClient({ fetch: () => Promise.resolve(answer({})) });
		const bound = vi.spyOn(client, "withContext");
		const ui = (n: number) => (
			<DashboardsProvider client={client} context={{ region: "eu" }}>
				<span>{n}</span>
			</DashboardsProvider>
		);
		const { rerender } = render(ui(1));
		rerender(ui(2));
		rerender(ui(3));
		expect(bound).toHaveBeenCalledTimes(1);
	});
});
