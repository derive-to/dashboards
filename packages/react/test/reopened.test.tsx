import type { TileResult, TilesRequest, ViewState } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAnswerMemory } from "../src/answer-memory";
import { Dashboard, DashboardsError, DashboardsProvider, ENGLISH } from "../src/index";
import { fakeClient, receipt } from "./fake";

// A dashboard opened again shows the answers it last drew while its tiles ask again, for the
// same viewer, client, filters and version. What may not be shown again is forgotten.

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

/** A client whose tiles wait while `net.held`, or are turned away while `net.away`. */
function client(net: { held: boolean; away: boolean }) {
	const asked: TilesRequest[] = [];
	const real = fakeClient(asked);
	return {
		asked,
		client: {
			...real,
			// The key a real client gives each context, which every answer is kept under.
			withContext(context: unknown) {
				return { ...this, contextKey: JSON.stringify(context) };
			},
			getDashboard(id: string) {
				return id === "refused"
					? Promise.reject(new DashboardsError(403, { code: "FORBIDDEN", message: "Not yours." }))
					: real.getDashboard(id);
			},
			async *tiles(request: TilesRequest, signal?: AbortSignal) {
				if (net.away)
					throw new DashboardsError(401, { code: "NO_HANDLER", message: "Signed out." });
				if (net.held) await new Promise(() => {});
				yield* real.tiles(request, signal);
			},
		},
	};
}

const page = (a: {
	client: ReturnType<typeof client>["client"];
	open: boolean;
	id?: string;
	viewer?: string | null;
	context?: unknown;
	view?: ViewState;
}) => (
	<DashboardsProvider
		client={a.client}
		locale="en-US"
		context={a.context}
		{...(a.viewer === null ? {} : { viewerKey: a.viewer ?? "ada" })}
	>
		{a.open ? (
			<Dashboard id={a.id ?? "default:acme"} view={a.view ?? { picks: {} }} />
		) : (
			<p>Elsewhere</p>
		)}
	</DashboardsProvider>
);

/** Opens the dashboard and reads it, then leaves it with its next answers held back. */
async function readThenLeft(viewer?: null) {
	const net = { held: false, away: false };
	const served = client(net);
	const as = viewer === undefined ? {} : { viewer };
	const shown = render(page({ client: served.client, open: true, ...as }));
	await screen.findByText("1,234");
	net.held = true;
	shown.rerender(page({ client: served.client, open: false, ...as }));
	expect(screen.queryByText("1,234")).toBeNull();
	return { net, served, shown };
}

describe("a dashboard opened again", () => {
	it("shows its last answers at once, busy, while it asks for them again", async () => {
		const { served, shown } = await readThenLeft();
		shown.rerender(page({ client: served.client, open: true }));
		const tile = (await screen.findByText("1,234")).closest(".dd-tile");
		expect(tile?.getAttribute("aria-busy")).toBe("true");
	});

	it("never shows a refusal from memory: that tile waits for its answer", async () => {
		const { served, shown } = await readThenLeft();
		shown.rerender(page({ client: served.client, open: true }));
		await screen.findByText("1,234");
		expect(screen.queryByText("Only admins can see revenue.")).toBeNull();
	});

	it("shows another viewer nothing of it", async () => {
		const { served, shown } = await readThenLeft();
		shown.rerender(page({ client: served.client, open: true, viewer: "bea" }));
		await screen.findByText("Open tasks");
		expect(screen.queryByText("1,234")).toBeNull();
	});

	it.each([
		["another host context", { context: { region: "eu" } }],
		["other picks", { view: { picks: { priority: { op: "equals", values: ["high"] } } } }],
	] as const)("shows nothing of it under %s", async (_name, change) => {
		const { served, shown } = await readThenLeft();
		shown.rerender(page({ client: served.client, open: true, ...change }));
		await screen.findByText("Open tasks");
		expect(screen.queryByText("1,234")).toBeNull();
	});

	it("shows nothing of it where the provider is given no viewer: another may have signed in", async () => {
		const { served, shown } = await readThenLeft(null);
		shown.rerender(page({ client: served.client, open: true, viewer: null }));
		await screen.findByText("Open tasks");
		expect(screen.queryByText("1,234")).toBeNull();
	});

	it("shows nothing of it once another dashboard was refused: what this viewer may see has changed", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { served, shown } = await readThenLeft();
		shown.rerender(page({ client: served.client, open: true, id: "refused" }));
		await screen.findByRole("alert");
		shown.rerender(page({ client: served.client, open: true }));
		await screen.findByText("Open tasks");
		expect(screen.queryByText("1,234")).toBeNull();
	});

	it("shows nothing of it once a request was turned away: the session may have ended", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { net, served, shown } = await readThenLeft();
		net.away = true;
		shown.rerender(page({ client: served.client, open: true }));
		await screen.findByText(ENGLISH.dashboardSignedOutShown);
		shown.rerender(page({ client: served.client, open: false }));
		net.away = false;
		shown.rerender(page({ client: served.client, open: true }));
		await screen.findByText("Open tasks");
		expect(screen.queryByText("1,234")).toBeNull();
	});
});

describe("the memory of answers", () => {
	const answer = (rows: number): TileResult => ({
		widgetId: "w",
		columns: [],
		rows: Array.from({ length: rows }, () => []),
		status: "complete",
		receipt,
	});
	const held = (memory: ReturnType<typeof createAnswerMemory>, keys: readonly string[]) =>
		keys.filter((key) => memory.get(key) !== undefined);

	it("holds the newest answers, by count and by rows, the oldest gone first", () => {
		const memory = createAnswerMemory({ answers: 2, rows: 10 });
		for (const key of ["a", "b", "c"]) memory.put(key, answer(1));
		expect(held(memory, ["a", "b", "c"])).toEqual(["b", "c"]);
		memory.put("b", answer(1));
		memory.put("d", answer(9));
		expect(held(memory, ["a", "b", "c", "d"])).toEqual(["b", "d"]);
		memory.put("e", answer(11));
		expect(held(memory, ["a", "b", "c", "d", "e"])).toEqual(["b", "d"]);
	});

	it("lets go of the one longest unread first", () => {
		const memory = createAnswerMemory({ answers: 2, rows: 10 });
		memory.put("a", answer(1));
		memory.put("b", answer(1));
		memory.get("a");
		memory.put("c", answer(1));
		expect(held(memory, ["a", "b", "c"])).toEqual(["a", "c"]);
	});

	it("drops a key's answer once its newest may not be shown again", () => {
		const memory = createAnswerMemory();
		memory.put("a", answer(1));
		memory.put("a", { widgetId: "w", error: { code: "FORBIDDEN", message: "No." } });
		expect(memory.get("a")).toBeUndefined();
	});

	it("drops all of a widget's answers once it is refused under any filter, and no other widget's", () => {
		const memory = createAnswerMemory();
		memory.put("w under EU", answer(1));
		memory.put("other", { ...answer(1), widgetId: "v" });
		memory.put("w under US", { widgetId: "w", error: { code: "FORBIDDEN", message: "No." } });
		expect(held(memory, ["w under EU", "w under US", "other"])).toEqual(["other"]);
	});
});
