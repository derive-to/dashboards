import type { Widget, WireQuery } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	DashboardsProvider,
	type TileError,
	type TileRendererProps,
	WidgetBuilder,
} from "../src/index";
import { SeriesSlotsContext } from "../src/scope";
import { type SeriesSlots, seriesSlots } from "../src/series-slots";
import { client } from "./builder-client";
import { rule } from "./stylesheet";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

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

	it("gives its renderer the zone the answer's days are cut in, as a tile on a dashboard does", async () => {
		const zones: (string | undefined)[] = [];
		const Spy = (props: TileRendererProps) => {
			zones.push(props.timeZone);
			return <p>drawn</p>;
		};
		render(
			<DashboardsProvider client={client([])} locale="en-US" renderers={{ number: Spy }}>
				<WidgetBuilder backLabel="Team overview" onSave={noop} onCancel={noop} />
			</DashboardsProvider>,
		);
		const search = await screen.findByRole("combobox");
		await screen.findByText("Hours logged");
		fireEvent.change(search, { target: { value: "hou" } });
		fireEvent.keyDown(search, { key: "Enter" });
		await screen.findByText("drawn");
		expect(zones.at(-1)).toBe("America/New_York");
	});

	it("gives its renderer the board's palette book, so a value wears the colour it wears on the board", async () => {
		const books: (SeriesSlots | undefined)[] = [];
		const Spy = (props: TileRendererProps) => {
			books.push(props.slots);
			return <p>drawn</p>;
		};
		const book = seriesSlots();
		render(
			<DashboardsProvider client={client([])} locale="en-US" renderers={{ number: Spy }}>
				<SeriesSlotsContext.Provider value={book}>
					<WidgetBuilder backLabel="Team overview" onSave={noop} onCancel={noop} />
				</SeriesSlotsContext.Provider>
			</DashboardsProvider>,
		);
		const search = await screen.findByRole("combobox");
		await screen.findByText("Hours logged");
		fireEvent.change(search, { target: { value: "hou" } });
		fireEvent.keyDown(search, { key: "Enter" });
		await screen.findByText("drawn");
		expect(books.at(-1)).toBe(book);
	});

	it("says it could not be drawn in its error state when its renderer throws, tells the host which, and the builder goes on", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const thrown = new Error("Expected two fields to group by.");
		const Throws = () => {
			throw thrown;
		};
		const told: TileError[] = [];
		const onError = (failed: TileError) => {
			told.push(failed);
		};
		render(
			<DashboardsProvider
				client={client([])}
				locale="en-US"
				renderers={{ number: Throws }}
				onError={onError}
			>
				<WidgetBuilder backLabel="Team overview" onSave={noop} onCancel={noop} />
			</DashboardsProvider>,
		);
		const search = await screen.findByRole("combobox");
		await screen.findByText("Hours logged");
		fireEvent.change(search, { target: { value: "hou" } });
		fireEvent.keyDown(search, { key: "Enter" });
		const said = await screen.findByText("This tile could not be drawn.");
		expect(screen.queryByText("Expected two fields to group by.")).toBeNull();
		expect(said.className).toBe("dd-tile-state dd-tile-error");
		expect(said.closest(".dd-builder-preview")).not.toBeNull();
		expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
		expect(told.map(({ componentStack: _stack, ...one }) => one)).toEqual([
			{ error: thrown, widgetId: "preview", kind: "number" },
		]);
	});
});
