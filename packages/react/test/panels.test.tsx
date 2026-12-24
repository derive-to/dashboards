import type { TilesRequest } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { fakeClient } from "./fake";
import { editable, show, without } from "./review-fixture";

afterEach(cleanup);

describe("history", () => {
	it("shows an earlier version in place, marked against the current one, and restores it after asking", async () => {
		const tiles: TilesRequest[] = [];
		const restored: unknown[] = [];
		const base = fakeClient(tiles);
		const client = editable({
			tiles: (request, signal) => base.tiles(request, signal),
			versions: () =>
				Promise.resolve({
					versions: [
						{ version: 2, author: { id: "u1" }, createdAt: "2026-11-12T10:00:00Z", basedOn: 1 },
						{ version: 1, author: { id: "u1" }, createdAt: "2026-11-11T10:00:00Z" },
					],
				}),
			version: () => Promise.resolve({ version: 1, document: without }),
			restore: (request) => {
				restored.push(request);
				return Promise.resolve({ dashboardId: "default:acme", version: 3 });
			},
		});
		render(
			<DashboardsProvider client={client} locale="en-US" authorName={() => "Ada"}>
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "History" }));
		const panel = await screen.findByRole("complementary", { name: "History" });
		// Each version names its author in the host's words, and the current one says so.
		expect(await within(panel).findByText("Current")).toBeTruthy();
		expect(within(panel).getAllByText(/· Ada$/u)).toHaveLength(2);
		fireEvent.click(await within(panel).findByRole("button", { name: /Version 1/u }));
		expect(await screen.findByText(/Viewing version 1/u)).toBeTruthy();
		await expect.poll(() => tiles.at(-1)).toMatchObject({ at: 1 });
		fireEvent.click(screen.getByRole("button", { name: "Restore" }));
		expect(screen.getByText(/It becomes version 3 for everyone/u)).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Restore as version 3" }));
		await expect.poll(() => restored).toMatchObject([{ dashboardId: "default:acme", version: 1 }]);
	});
});

describe("history of a dashboard its host fills in for the viewer", () => {
	it("marks the tiles that differ from the live one as saved, not from what the host filled in", async () => {
		const base = fakeClient([]);
		const shown = structuredClone(without);
		for (const widget of Object.values(shown.widgets)) widget.title = `${widget.title} (yours)`;
		const client = editable({
			getDashboard: (id) =>
				Promise.resolve({
					id,
					version: 2,
					document: without,
					shown,
					can: { edit: true, manage: true },
				}),
			tiles: (request, signal) => base.tiles(request, signal),
			versions: () =>
				Promise.resolve({ versions: [{ version: 1, createdAt: "2026-11-11T10:00:00Z" }] }),
			version: () => Promise.resolve({ version: 1, document: without }),
		});
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "History" }));
		const panel = await screen.findByRole("complementary", { name: "History" });
		fireEvent.click(await within(panel).findByRole("button", { name: /Version 1/u }));
		expect(await screen.findByText(/Viewing version 1/u)).toBeTruthy();
		expect(document.querySelectorAll("[data-mark]")).toHaveLength(0);
	});
});

describe("history for a viewer", () => {
	it("lists the versions to read, with nothing to open, since earlier versions need edit", async () => {
		const client = {
			...editable({}),
			getDashboard: (id: string) =>
				Promise.resolve({ id, version: 2, document: without, can: { edit: false, manage: false } }),
			versions: () =>
				Promise.resolve({
					versions: [
						{ version: 2, createdAt: "2026-11-12T10:00:00Z" },
						{ version: 1, createdAt: "2026-11-11T10:00:00Z" },
					],
				}),
		};
		show(client);
		fireEvent.click(await screen.findByRole("button", { name: "History" }));
		const panel = await screen.findByRole("complementary", { name: "History" });
		expect(await within(panel).findByText("Version 1")).toBeTruthy();
		expect(within(panel).queryByRole("button", { name: /Version 1/u })).toBeNull();
	});
});

describe("a shared link", () => {
	it("opens with its tab and filters, says what it could not keep, and Share copies it", async () => {
		const copied: string[] = [];
		Object.defineProperty(globalThis.navigator, "clipboard", {
			value: { writeText: (text: string) => Promise.resolve(void copied.push(text)) },
			configurable: true,
		});
		const tiles: TilesRequest[] = [];
		render(
			<DashboardsProvider
				client={{ ...editable({}), tiles: (request) => fakeClient(tiles).tiles(request) }}
				locale="en-US"
			>
				<Dashboard
					id="default:acme"
					view={{
						picks: {
							priority: { op: "equals", values: ["high"] },
							gone: { op: "equals", values: ["x"] },
						},
					}}
					linkFor={(view) => `https://host/d?view=${JSON.stringify(view)}`}
				/>
			</DashboardsProvider>,
		);
		expect(await screen.findByText(/which this dashboard does not have/u)).toBeTruthy();
		await expect
			.poll(() => tiles.at(-1))
			.toMatchObject({ picks: { priority: { op: "equals", values: ["high"] } } });
		fireEvent.click(screen.getByRole("button", { name: "Share" }));
		await expect
			.poll(() => copied)
			.toEqual(['https://host/d?view={"picks":{"priority":{"op":"equals","values":["high"]}}}']);
	});
});
