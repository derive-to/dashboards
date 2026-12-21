import type { TilesRequest, ViewState } from "@derive-to/dashboards-core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dashboard, DashboardsError, DashboardsProvider, ENGLISH } from "../src/index";
import { fakeClient } from "./fake";

afterEach(cleanup);

/** A client whose tiles request never arrives while `net.offline`, as fetch fails offline. */
function flaky(net: { offline: boolean }) {
	const real = fakeClient([]);
	return {
		...real,
		tiles: (request: TilesRequest, signal?: AbortSignal) =>
			net.offline
				? (async function* () {
						await Promise.resolve();
						yield* [];
						throw new TypeError("Failed to fetch");
					})()
				: real.tiles(request, signal),
	};
}

/** A server that fails every tiles request with a 500 while `net.failing`. */
function failing(net: { failing: boolean }) {
	const real = fakeClient([]);
	return {
		...real,
		tiles: (request: TilesRequest, signal?: AbortSignal) =>
			net.failing
				? (async function* () {
						await Promise.resolve();
						yield* [];
						throw new DashboardsError(500, { code: "INTERNAL", message: "Internal error." });
					})()
				: real.tiles(request, signal),
	};
}

/** A sign-in layer that answers every tiles request in the handler's place, as the client reports it. */
function signedOut() {
	const real = fakeClient([]);
	return {
		...real,
		tiles: () =>
			(async function* () {
				await Promise.resolve();
				yield* [];
				throw new DashboardsError(401, {
					code: "NO_HANDLER",
					message: "Something in front of the dashboards handler answered /api/t (401).",
				});
			})(),
	};
}

describe("tiles a sign-in layer answered for", () => {
	it("say the session may have ended, and tell whoever set the page up in the console", async () => {
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		render(
			<DashboardsProvider client={signedOut()} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const said = await screen.findAllByText(/Your session may have ended/u);
		expect(said.length).toBeGreaterThan(0);
		expect(screen.queryByText(/can't be reached/u)).toBeNull();
		expect(screen.queryByText(/in front of the dashboards handler/u)).toBeNull();
		expect(logged.mock.calls.flat().join(" ")).toContain("in front of the dashboards handler");
		logged.mockRestore();
	});
});

describe("tiles the server failed", () => {
	it("say the server failed, not the connection, and each offers Try again, which asks again", async () => {
		const net = { failing: true };
		render(
			<DashboardsProvider client={failing(net)} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const said = await screen.findAllByText(/The server couldn't load this tile/u);
		expect(said.length).toBeGreaterThan(0);
		expect(screen.queryByText(/connection/u)).toBeNull();
		net.failing = false;
		const [retry] = screen.getAllByRole("button", { name: "Try again" });
		act(() => {
			retry?.click();
		});
		expect(await screen.findByText("1,234")).toBeTruthy();
		expect(screen.queryByText(/couldn't load this tile/u)).toBeNull();
	});
});

/** A dropped connection: the tiles request never arrives, then the browser is back online. */
describe("tiles after a dropped connection", () => {
	it("say it quietly, and fill in on their own once the browser is back online", async () => {
		const net = { offline: true };
		const client = flaky(net);
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		expect((await screen.findAllByText(/Couldn't load this tile/u)).length).toBeGreaterThan(0);
		expect(screen.queryAllByRole("alert")).toHaveLength(0);
		net.offline = false;
		act(() => {
			globalThis.dispatchEvent(new Event("online"));
		});
		expect(await screen.findByText("1,234")).toBeTruthy();
		expect(screen.queryByText(/Couldn't load this tile/u)).toBeNull();
	});
});

/** A client whose tiles fail the way `how` says once told to, and the switch that tells it. */
const BROKEN = {
	"the connection dropped": () => {
		const net = { offline: false };
		const fail = (down: boolean) => {
			net.offline = down;
		};
		return { client: flaky(net), fail };
	},
	"the server failed": () => {
		const net = { failing: false };
		const fail = (down: boolean) => {
			net.failing = down;
		};
		return { client: failing(net), fail };
	},
};

const picked: ViewState = { picks: { priority: { op: "equals", values: ["high"] } } };

describe("tiles whose answer to a new pick did not arrive", () => {
	// The tiles kept the numbers of the filters before under the new pick's chip, and nothing
	// said so until the next try, fifteen seconds on, brought the answer.
	it.each(["the connection dropped", "the server failed"] as const)(
		"say they are not updated yet when %s, and stop saying it once the answer is in",
		async (how) => {
			const { client, fail } = BROKEN[how]();
			const board = (view: ViewState) => (
				<DashboardsProvider client={client} locale="en-US">
					<Dashboard id="default:acme" view={view} />
				</DashboardsProvider>
			);
			const shown = render(board({ picks: {} }));
			expect(await screen.findByText("1,234")).toBeTruthy();
			fail(true);
			shown.rerender(board(picked));
			const notes = await screen.findAllByText(ENGLISH.tileNotUpdatedYet);
			expect(notes.length).toBeGreaterThan(0);
			// A tile's note is read only when the tile is reached: one line for the whole board
			// says it as it happens, in a region a screen reader hears.
			const said = screen.getByText(ENGLISH.tilesNotUpdatedYet(notes.length));
			expect(said.getAttribute("role")).toBe("status");
			const tile = screen.getByText("1,234").closest<HTMLElement>(".dd-tile");
			expect(tile?.dataset.notUpdated).toBe("");
			// No tile is up to date, so the board's line is the one seen, with a way to ask now.
			expect(notes.every((note) => note.classList.contains("dd-sr-only"))).toBe(true);
			expect(said.parentElement?.classList.contains("dd-unreachable")).toBe(true);
			expect(said.nextElementSibling?.textContent).toBe(ENGLISH.drillRetry);
			// It is not the viewer's session: nothing says to sign in.
			expect(screen.queryAllByText(ENGLISH.tileNotUpdated)).toEqual([]);
			fail(false);
			const again = said.nextElementSibling as HTMLElement;
			again.focus();
			fireEvent.click(again);
			await vi.waitFor(() => {
				expect(screen.queryAllByText(ENGLISH.tileNotUpdatedYet)).toEqual([]);
			});
			// The button is gone, and its focus is on the line it was in, not lost to the page.
			expect(document.activeElement).toBe(said.parentElement);
			// The region stays, empty, for the next time.
			expect(said.isConnected).toBe(true);
			expect(said.textContent).toBe("");
		},
	);
});
