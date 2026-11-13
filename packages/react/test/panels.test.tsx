import type { TilesRequest } from "@derive-dashboards/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { fakeClient } from "./fake";
import { draftOf, editable, preview, removed, show, without } from "./review-fixture";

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
						{ version: 2, createdAt: "2026-11-12T10:00:00Z" },
						{ version: 1, createdAt: "2026-11-11T10:00:00Z" },
					],
				}),
			version: () => Promise.resolve({ version: 1, document: without }),
			restore: (request) => {
				restored.push(request);
				return Promise.resolve({ dashboardId: "default:acme", version: 3 });
			},
		});
		show(client);
		fireEvent.click(await screen.findByRole("button", { name: "History" }));
		const panel = await screen.findByRole("complementary", { name: "History" });
		fireEvent.click(await within(panel).findByRole("button", { name: /Version 1/u }));
		expect(await screen.findByText(/Viewing version 1/u)).toBeTruthy();
		await expect.poll(() => tiles.at(-1)).toMatchObject({ at: 1 });
		fireEvent.click(screen.getByRole("button", { name: "Restore" }));
		expect(screen.getByText(/It becomes version 3 for everyone/u)).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Restore as version 3" }));
		await expect.poll(() => restored).toMatchObject([{ version: 1 }]);
	});
});

describe("an agent's proposal", () => {
	it("waits in its own bar, and Review makes it the person's draft and opens the review", async () => {
		const proposed = {
			...draftOf(1, without, [removed], 1),
			proposedBy: { id: "bot", kind: "agent" as const },
		};
		const client = editable({
			proposals: () =>
				Promise.resolve({
					proposals: [
						{
							dashboardId: "default:acme",
							title: "Acme",
							agent: { id: "bot", kind: "agent", for: "u1" },
							baseVersion: 2,
							revision: 1,
							changes: [removed],
							updatedAt: "2026-11-12T10:00:00Z",
						},
					],
				}),
			adoptProposal: () => Promise.resolve(proposed),
			previewDraft: () => Promise.resolve(preview({ head: 2, base: 2 })),
		});
		render(
			<DashboardsProvider client={client} locale="en-US" authorName={() => "Research agent"}>
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		expect(await screen.findByText("Research agent proposes 1 change")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Review" }));
		expect(await screen.findByText("From Research agent's proposal")).toBeTruthy();
		expect(await screen.findByRole("complementary", { name: "Review changes" })).toBeTruthy();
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
					view={{ picks: { priority: "high", gone: 1 } }}
					linkFor={(view) => `https://host/d?view=${JSON.stringify(view)}`}
				/>
			</DashboardsProvider>,
		);
		expect(await screen.findByText(/which this dashboard does not have/u)).toBeTruthy();
		await expect.poll(() => tiles.at(-1)).toMatchObject({ picks: { priority: "high" } });
		fireEvent.click(screen.getByRole("button", { name: "Share" }));
		await expect.poll(() => copied).toEqual(['https://host/d?view={"picks":{"priority":"high"}}']);
	});
});
