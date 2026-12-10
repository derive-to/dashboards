import type { TilesRequest } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, type DashboardsClient, DashboardsProvider } from "../src/index";
import { fakeClient } from "./fake";

afterEach(cleanup);

/** A client whose `held`th tile stream (from 0) waits until `answer` is called; the others answer at once. */
function heldAt(held: number) {
	const calls: TilesRequest[] = [];
	const base = fakeClient([]);
	let answer = (): void => {};
	const gate = new Promise<void>((resolve) => {
		answer = resolve;
	});
	const client: DashboardsClient = {
		...base,
		async *tiles(request, signal) {
			const at = calls.length;
			calls.push(request);
			const stream = base.tiles(request, signal);
			if (at === held) await gate;
			yield* stream;
		},
	};
	return {
		client,
		calls,
		answer: () => {
			answer();
		},
	};
}

const tileOf = (widget: string) =>
	document.querySelector<HTMLElement>(`.dd-cell[data-widget$="${widget}"] .dd-tile`);
/** Whether the tile shows the moving line: a request asks for it now. */
const asking = (widget: string) => String(tileOf(widget)?.dataset.asking !== undefined);
/** Whether the tile is busy: its answer for these filters has not come. */
const busy = (widget: string) => tileOf(widget)?.getAttribute("aria-busy");

describe("a tile at work", () => {
	it("shows it only while a stream asks for it; a tile still queued behind it does not", async () => {
		const { client, calls, answer } = heldAt(0);
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" editable={false} leadWidget="revenue" />
			</DashboardsProvider>,
		);
		await screen.findByText("Open tasks");
		await expect.poll(() => calls.length).toBe(1);
		expect(calls[0]?.tiles.map((t) => t.widgetId)).toEqual(["revenue"]);
		await expect.poll(() => asking("revenue")).toBe("true");
		// Still queued: busy for a screen reader, without the moving line.
		expect(asking("open")).toBe("false");
		expect(busy("open")).toBe("true");
		answer();
		await expect.poll(() => calls.length).toBe(2);
		await expect.poll(() => busy("open")).toBe("false");
		expect(asking("open")).toBe("false");
		expect(await screen.findByText("1,234")).toBeTruthy();
	});

	it("acts on no old answer while queued: its CSV waits for the answer to these filters", async () => {
		// The first stream after the filters change (the lead tile's) holds: the others are queued.
		const { client, calls } = heldAt(2);
		const page = (last: number) => (
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard
					id="default:acme"
					editable={false}
					leadWidget="revenue"
					view={{ picks: { range: { last, unit: "day", includeCurrent: true } } }}
					onViewChange={() => {}}
				/>
			</DashboardsProvider>
		);
		const { rerender } = render(page(7));
		const csv = await screen.findByRole("button", { name: "Download Open tasks as CSV" });
		await expect.poll(() => csv.hasAttribute("disabled")).toBe(false);
		rerender(page(30));
		await expect.poll(() => calls.length).toBe(3);
		// It keeps its old answer, busy, and offers no download of it.
		expect(busy("open")).toBe("true");
		expect(asking("open")).toBe("false");
		expect(
			screen.getByRole("button", { name: "Download Open tasks as CSV" }).hasAttribute("disabled"),
		).toBe(true);
	});
});
