import type { TilesRequest, ViewState } from "@derive-to/dashboards-core";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Dashboard,
	type DashboardsClient,
	DashboardsError,
	DashboardsProvider,
	ENGLISH,
} from "../src/index";
import { fakeClient } from "./fake";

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

/** A client whose tiles are turned away once `session.ended`, counting the tiles requests. */
function ending(session: { ended: boolean }) {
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
				throw turnedAway();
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
async function pickAfterTheSessionEnded() {
	vi.useFakeTimers({ shouldAdvanceTime: true });
	vi.spyOn(console, "error").mockImplementation(() => {});
	const session = { ended: false };
	const { client, asked } = ending(session);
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
