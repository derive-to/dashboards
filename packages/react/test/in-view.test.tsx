import type { Doc } from "@derive-to/dashboards-core";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { doc as base } from "./fake";
import { draftClient } from "./fake-draft";

afterEach(cleanup);

// A dashboard opened to edit with a tile in view (`startEditing inView`), as Explore's Save to
// tile and Add to dashboard open one: the tile is brought into view wherever it is, on the tab
// that opens first or on another.

const two: Doc = {
	...base,
	tabs: [
		...base.tabs,
		{ id: "second", title: "Second", layout: [{ widget: "late", x: 0, y: 0, w: 6, h: 2 }] },
	],
	widgets: { ...base.widgets, late: { kind: "number", title: "Late tasks", queries: {} } },
};

const tabOf = (name: string) => screen.getByRole("tab", { name });
/** The widget whose tile holds the focus. */
const focusedTile = () =>
	document.activeElement?.closest<HTMLElement>("[data-widget]")?.dataset["widget"];

function open(inView: string) {
	const { client } = draftClient(two);
	render(
		<DashboardsProvider client={client} locale="en-US">
			<Dashboard id="default:acme" startEditing inView={inView} />
		</DashboardsProvider>,
	);
}

describe("a dashboard opened with a tile in view", () => {
	it("opens the tab the tile is on, with the tile's Edit focused", async () => {
		open("late");
		await waitFor(() => {
			expect(tabOf("Second").getAttribute("aria-selected")).toBe("true");
		});
		await waitFor(() => {
			expect(focusedTile()).toBe("late");
		});
		expect(document.activeElement?.classList.contains("dd-tile-edit")).toBe(true);
	});

	it("stays on the first tab for a tile that is on it", async () => {
		open("revenue");
		await waitFor(() => {
			expect(focusedTile()).toBe("revenue");
		});
		expect(tabOf("Overview").getAttribute("aria-selected")).toBe("true");
	});
});
