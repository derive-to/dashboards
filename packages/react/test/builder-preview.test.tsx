import type { Widget, WireQuery } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DashboardsProvider, WidgetBuilder } from "../src/index";
import { client } from "./builder-client";
import { rule } from "./stylesheet";

afterEach(cleanup);

const noop = (_widget?: Widget): void => {};

// The builder's preview is a tile: its title sits in a tile's header, as on a dashboard. A
// title grows to fill the room it has (`flex: 1 1 8ch`), which in a header is along its row;
// set straight into the tile, which is a column, it grew down the tile instead and left the
// chart a strip at the bottom.

describe("the builder's preview", () => {
	it("draws its title in a tile's header, so the title grows along the header and not down the tile", async () => {
		const runs: WireQuery[] = [];
		const { container } = render(
			<DashboardsProvider client={client(runs)} locale="en-US">
				<WidgetBuilder backLabel="Team overview" onSave={noop} onCancel={noop} />
			</DashboardsProvider>,
		);
		const search = await screen.findByRole("combobox");
		await screen.findByText("Hours logged");
		fireEvent.change(search, { target: { value: "hou" } });
		fireEvent.keyDown(search, { key: "Enter" });
		await expect.poll(() => runs.length).toBeGreaterThan(0);
		const title = container.querySelector(".dd-builder-preview .dd-tile-title");
		expect(title?.textContent).toBe("Hours logged");
		expect(title?.parentElement?.classList.contains("dd-tile-header")).toBe(true);
		expect(title?.parentElement?.parentElement?.classList.contains("dd-builder-preview")).toBe(
			true,
		);
		// What the header guards against: the title's own rule grows it.
		expect(rule(".dd-tile-title")).toContain("flex: 1 1 8ch;");
	});
});
