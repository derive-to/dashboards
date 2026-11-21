import type { Picks, TilesRequest, ViewState } from "@derive-to/dashboards-core";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Dashboard,
	type DashboardsClient,
	DashboardsError,
	DashboardsProvider,
	ENGLISH,
} from "../src/index";
import { useTiles } from "../src/useTiles";
import { doc, fakeClient } from "./fake";
import { theme } from "./stylesheet";

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

// A viewer picks a filter after their session ended. The dashboard itself is not read again,
// only its tiles, and a sign-in layer turns that request away. The tiles kept the numbers from
// before the pick, under the new pick's chip, and nothing on the page said so.

/** What the client says when a sign-in layer answers in the handler's place. */
const turnedAway = () =>
	new DashboardsError(401, {
		code: "NO_HANDLER",
		message: "Something in front of the dashboards handler answered /tiles (401).",
	});

/** What the handler itself answers when the host's `viewer` finds nobody signed in. */
const ownRefusal = () =>
	new DashboardsError(401, { code: "UNAUTHORIZED", message: "Sign in first." });

/** A client whose tiles are turned away (`refusal`) once `session.ended`, counting the tiles requests. */
function ending(session: { ended: boolean }, refusal: () => DashboardsError = turnedAway) {
	const real = fakeClient([]);
	const asked = { tiles: 0 };
	const client: DashboardsClient = {
		...real,
		tiles: (request: TilesRequest, signal?: AbortSignal) => {
			asked.tiles += 1;
			if (!session.ended) return real.tiles(request, signal);
			return (async function* () {
				await Promise.resolve();
				yield* [];
				throw refusal();
			})();
		},
	};
	return { client, asked };
}

const picked: ViewState = { picks: { priority: { op: "equals", values: ["high"] } } };

const board = (client: DashboardsClient, view: ViewState) => (
	<DashboardsProvider client={client} locale="en-US">
		<Dashboard id="default:acme" view={view} />
	</DashboardsProvider>
);

/** Shows the dashboard, ends the session, then picks a filter: only the tiles are asked for. */
async function pickAfterTheSessionEnded(refusal?: () => DashboardsError) {
	vi.useFakeTimers({ shouldAdvanceTime: true });
	vi.spyOn(console, "error").mockImplementation(() => {});
	const session = { ended: false };
	const { client, asked } = ending(session, refusal);
	const shown = render(board(client, { picks: {} }));
	expect(await screen.findByText("1,234")).toBeTruthy();
	session.ended = true;
	shown.rerender(board(client, picked));
	await screen.findAllByText(ENGLISH.tileNotUpdated);
	return { session, asked };
}

const tileOf = (text: string) => screen.getByText(text).closest<HTMLElement>(".dd-tile");

describe("tiles a sign-in layer turned away after a new pick", () => {
	it("show the banner at once, with no focus or online event", async () => {
		await pickAfterTheSessionEnded();
		const banner = screen.getByText(ENGLISH.dashboardSignedOutShown);
		expect(banner.getAttribute("role")).toBe("status");
	});

	it("say on the tile that its numbers are not for these filters, dimmed, and are not asked for again on a timer", async () => {
		const { asked } = await pickAfterTheSessionEnded();
		const tile = tileOf("1,234");
		expect(tile?.textContent).toContain(ENGLISH.tileNotUpdated);
		expect(tile?.dataset.notUpdated).toBe("");
		expect(tile?.getAttribute("aria-busy")).toBe("false");
		const before = asked.tiles;
		await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
		expect(asked.tiles).toBe(before);
	});

	it("are asked for again when the viewer comes back signed in, and the note and banner go", async () => {
		const { session, asked } = await pickAfterTheSessionEnded();
		const before = asked.tiles;
		session.ended = false;
		act(() => {
			globalThis.dispatchEvent(new Event("focus"));
		});
		expect(asked.tiles).toBe(before + 1);
		await act(() => vi.advanceTimersByTimeAsync(100));
		expect(screen.queryAllByText(ENGLISH.tileNotUpdated)).toEqual([]);
		expect(screen.queryByText(ENGLISH.dashboardSignedOutShown)).toBeNull();
		expect(tileOf("1,234")?.dataset.notUpdated).toBeUndefined();
	});
});

/** The same client, each tile's answer saying the Priority filter did not reach it. */
function unreached(client: DashboardsClient): DashboardsClient {
	return {
		...client,
		tiles: async function* (request: TilesRequest, signal?: AbortSignal) {
			for await (const line of client.tiles(request, signal)) {
				if ("done" in line || !line.ok) yield line;
				else {
					const receipt = {
						...line.result.receipt,
						coverage: { applied: [], dropped: ["priority"] },
					};
					yield { ...line, result: { ...line.result, receipt } };
				}
			}
		},
	};
}

describe("a tile not updated whose last answer said a filter did not reach it", () => {
	it("no longer says so: that was of the picks before, and the note says it is not for these", async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		vi.spyOn(console, "error").mockImplementation(() => {});
		const session = { ended: false };
		const client = unreached(ending(session).client);
		const shown = render(board(client, picked));
		expect((await screen.findAllByText("Not filtered by Priority")).length).toBeGreaterThan(0);
		session.ended = true;
		shown.rerender(board(client, { picks: {} }));
		await screen.findAllByText(ENGLISH.tileNotUpdated);
		expect(screen.queryAllByText("Not filtered by Priority")).toEqual([]);
	});
});

describe("tiles the handler itself refused with its 401, the host's viewer having found no one", () => {
	// The quick-start's own setup: `viewer` answers null once the session is over, so the
	// handler says 401 itself. The tiles kept the old numbers under the new pick with no word.
	it("say they are not updated, under the same banner, and are not asked for again on a timer", async () => {
		const { asked } = await pickAfterTheSessionEnded(ownRefusal);
		expect(screen.getByText(ENGLISH.dashboardSignedOutShown)).toBeTruthy();
		expect(tileOf("1,234")?.dataset.notUpdated).toBe("");
		const before = asked.tiles;
		await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
		expect(asked.tiles).toBe(before);
	});
});

/** Every rule's selector list and body in the theme, flattened out of its layer and media blocks. */
const rules = () =>
	[...theme.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].map(([, selectors = "", body = ""]) => ({
		selectors: selectors
			.replaceAll(/\/\*[\s\S]*?\*\//gu, "")
			// Commas inside `:is(...)` are one selector's.
			.split(/,(?![^(]*\))/u)
			.map((s) => s.replaceAll(/\s+/gu, " ").trim()),
		body,
	}));

describe("a tile not updated for these filters", () => {
	it("is never dimmed as a whole, so its small text keeps its contrast; only the headline value and a chart's shapes are", () => {
		const dimmed = rules().filter((r) => /\bopacity\s*:/u.test(r.body));
		const selectors = dimmed.flatMap((r) => r.selectors);
		expect(selectors).not.toContain(".dd-tile[data-not-updated] .dd-tile-body");
		expect(selectors.filter((s) => s.startsWith(".dd-tile[data-not-updated]"))).toEqual([
			".dd-tile[data-not-updated] .dd-number-value",
			".dd-tile[data-not-updated] .dd-chart-picture svg :is(path, rect, circle, line, polygon, polyline, ellipse)",
		]);
	});

	it("points each of its marks at the note that says so", async () => {
		await pickAfterTheSessionEnded();
		const tile = tileOf("1,234");
		const note = tile?.querySelector(".dd-not-updated");
		expect(note?.id).toBeTruthy();
		const value = tile?.querySelector(".dd-number-value");
		expect(value?.getAttribute("role")).toBe("button");
		expect(value?.getAttribute("aria-describedby")).toBe(note?.id);
	});

	it("leaves the marks of an updated tile without a description", async () => {
		const { client } = ending({ ended: false });
		render(board(client, { picks: {} }));
		const value = (await screen.findByText("1,234")).closest(".dd-number-value");
		expect(value?.getAttribute("role")).toBe("button");
		expect(value?.hasAttribute("aria-describedby")).toBe(false);
	});
});

describe("the set of tiles not updated", () => {
	const wrapper = (client: DashboardsClient) =>
		function Wrapper({ children }: { children: ReactNode }) {
			return (
				<DashboardsProvider client={client} locale="en-US">
					{children}
				</DashboardsProvider>
			);
		};
	const tab = doc.tabs[0];

	it("is the same object from render to render while the same tiles are in it, and while none are", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const session = { ended: false };
		const { client } = ending(session);
		const { result, rerender } = renderHook(
			({ picks }: { picks: Picks }) =>
				useTiles({ dashboardId: "default:acme", doc, tab, picks, source: undefined }),
			{ wrapper: wrapper(client), initialProps: { picks: {} } },
		);
		await expect.poll(() => result.current.results.size).toBeGreaterThan(0);
		const none = result.current.notUpdated;
		rerender({ picks: {} });
		expect(result.current.notUpdated).toBe(none);
		session.ended = true;
		rerender({ picks: picked.picks });
		await expect.poll(() => result.current.notUpdated.size).toBeGreaterThan(0);
		const stale = result.current.notUpdated;
		rerender({ picks: picked.picks });
		expect(result.current.notUpdated).toBe(stale);
	});
});
