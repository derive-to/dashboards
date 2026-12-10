import type { TilesRequest } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, type DashboardsClient, DashboardsProvider } from "../src/index";
import { fakeClient } from "./fake";

afterEach(cleanup);

/** A client whose first tile stream holds until `answer` is called; later streams answer at once. */
function firstHeld() {
	const calls: TilesRequest[] = [];
	const base = fakeClient([]);
	let answer = (): void => {};
	const held = new Promise<void>((resolve) => {
		answer = resolve;
	});
	const client: DashboardsClient = {
		...base,
		async *tiles(request, signal) {
			const first = calls.length === 0;
			calls.push(request);
			const stream = base.tiles(request, signal);
			if (first) await held;
			yield* stream;
		},
	};
	return { client, calls, answer: () => answer() };
}

const busy = (widget: string) =>
	document.querySelector(`.dd-cell[data-widget$="${widget}"] .dd-tile`)?.getAttribute("aria-busy");

describe("a tile at work", () => {
	it("shows it only while a stream asks for it; a tile still queued behind it does not", async () => {
		const { client, calls, answer } = firstHeld();
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" editable={false} leadWidget="revenue" />
			</DashboardsProvider>,
		);
		await screen.findByText("Open tasks");
		await expect.poll(() => calls.length).toBe(1);
		expect(calls[0]?.tiles.map((t) => t.widgetId)).toEqual(["revenue"]);
		await expect.poll(() => busy("revenue")).toBe("true");
		expect(busy("open")).toBe("false");
		answer();
		await expect.poll(() => calls.length).toBe(2);
		await expect.poll(() => busy("open")).toBe("false");
		expect(await screen.findByText("1,234")).toBeTruthy();
	});
});
