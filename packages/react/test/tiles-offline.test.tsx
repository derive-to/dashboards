import type { TilesRequest } from "@derive-to/dashboards-core";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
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
