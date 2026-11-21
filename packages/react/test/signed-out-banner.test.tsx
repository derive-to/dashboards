import type { TilesRequest } from "@derive-to/dashboards-core";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Dashboard,
	type DashboardsClient,
	DashboardsError,
	DashboardsProvider,
} from "../src/index";
import { fakeClient } from "./fake";
import { rule } from "./stylesheet";

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

// A dashboard already shown stays while it cannot be read again, and says why quietly. Where a
// sign-in layer turned the viewer away, the server was reached: waiting for a connection will
// not bring it back, and asking again on a timer only asks the sign-in layer again.

/** What the client says when a sign-in layer answers in the handler's place. */
const turnedAway = (path: string) =>
	new DashboardsError(401, {
		code: "NO_HANDLER",
		message: `Something in front of the dashboards handler answered ${path} (401).`,
	});

/** A client that answers until `session.ended`, then is turned away on every request, counting them. */
function ending(session: { ended: boolean }, path: string) {
	const real = fakeClient([]);
	const asked = { dashboard: 0, tiles: 0 };
	const client: DashboardsClient = {
		...real,
		getDashboard: (id) => {
			asked.dashboard += 1;
			return session.ended ? Promise.reject(turnedAway(`${path}/get`)) : real.getDashboard(id);
		},
		tiles: (request: TilesRequest, signal?: AbortSignal) => {
			asked.tiles += 1;
			if (!session.ended) return real.tiles(request, signal);
			return (async function* () {
				await Promise.resolve();
				yield* [];
				throw turnedAway(`${path}/tiles`);
			})();
		},
	};
	return { client, asked };
}

const show = (client: DashboardsClient) =>
	render(
		<DashboardsProvider client={client} locale="en-US">
			<Dashboard id="default:acme" />
		</DashboardsProvider>,
	);

describe("a dashboard shown when the session ends", () => {
	it("says the session may have ended, not that the server cannot be reached, and stops asking", async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		vi.spyOn(console, "error").mockImplementation(() => {});
		const session = { ended: false };
		const { client, asked } = ending(session, "/a");
		show(client);
		expect(await screen.findByText("1,234")).toBeTruthy();
		session.ended = true;
		// Past the time a read is shared with the one just made.
		await act(() => vi.advanceTimersByTimeAsync(10_000));
		act(() => {
			globalThis.dispatchEvent(new Event("online"));
		});
		const banner = await screen.findByText(/Your session may have ended/u);
		expect(banner.getAttribute("role")).toBe("status");
		expect(banner.textContent).toContain("Showing what was last loaded");
		expect(screen.queryByText(/Can't reach the server|connection/u)).toBeNull();
		// The last answers stay.
		expect(screen.getByText("1,234")).toBeTruthy();
		// It comes after the tiles, so its coming moves neither the header nor a tile.
		const tile = screen.getByText("1,234").closest(".dd-tile");
		expect(tile?.compareDocumentPosition(banner)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
		expect(banner.parentElement?.lastElementChild).toBe(banner);
		const before = asked.dashboard;
		await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
		expect(asked.dashboard).toBe(before);
	});
});

describe("tiles a sign-in layer turned away", () => {
	it("are not asked for again on a timer, only when the viewer comes back to the page", async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { client, asked } = ending({ ended: true }, "/b");
		// The dashboard itself is read; only its tiles are turned away.
		const real = fakeClient([]);
		show({ ...client, getDashboard: (id) => real.getDashboard(id) });
		expect((await screen.findAllByText(/Your session may have ended/u)).length).toBeGreaterThan(0);
		const before = asked.tiles;
		await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
		expect(asked.tiles).toBe(before);
		act(() => {
			globalThis.dispatchEvent(new Event("focus"));
		});
		expect(asked.tiles).toBe(before + 1);
	});
});

describe("the banner's place", () => {
	it("rides at the foot of the dashboard's view on the surface, over the tiles it scrolls past", () => {
		const banner = rule(".dd-unreachable");
		expect(banner).toMatch(/position: sticky;/u);
		expect(banner).toMatch(/bottom: var\(--dd-gap\);/u);
		expect(banner).toMatch(/background: var\(--dd-surface\);/u);
		// The Share panel at a phone's foot stays over it.
		const z = (text: string) => Number(/z-index: (\d+);/u.exec(text)?.[1]);
		expect(z(banner)).toBeLessThan(z(rule(".dd-share-panel")));
	});
});
