import type { Doc } from "@derive-dashboards/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, type DashboardsClient, DashboardsProvider } from "../src/index";
import { doc, fakeClient } from "./fake";

afterEach(cleanup);

describe("editing", () => {
	it("edits a draft only the editor sees, then publishes it", async () => {
		const sent: unknown[] = [];
		const base = fakeClient([]);
		const draft = (revision: number, d: Doc) => ({
			dashboardId: "default:acme",
			authorId: "u1",
			generation: 1,
			revision,
			baseVersion: 0,
			doc: d,
		});
		const { open: _, ...rest } = doc.widgets;
		const without: Doc = {
			...doc,
			widgets: rest,
			tabs: doc.tabs.map((t) => ({ ...t, layout: t.layout.filter((i) => i.widget !== "open") })),
		};
		const client: DashboardsClient = {
			...base,
			dashboard: (id) =>
				Promise.resolve({ id, version: 0, document: doc, can: { edit: true, manage: false } }),
			startDraft: () => Promise.resolve(draft(0, doc)),
			applyDraft: (request) => {
				sent.push(request);
				return Promise.resolve({ draft: draft(1, without), acknowledged: [] });
			},
			publishDraft: (request) => {
				sent.push(request);
				return Promise.resolve({ dashboardId: "default:acme", version: 1 });
			},
		};
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		expect(await screen.findByText(/Only you see these changes/u)).toBeTruthy();
		const tile = screen.getByText("Open tasks").closest("section");
		fireEvent.click(within(tile as HTMLElement).getByRole("button", { name: "Remove Open tasks" }));
		await expect.poll(() => screen.queryByText("Open tasks")).toBeNull();
		expect(await screen.findByText("Removed Open tasks.")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Undo" }));
		await expect.poll(() => screen.queryByText("Removed Open tasks.")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Publish" }));
		await expect.poll(() => screen.queryByText(/Only you see these changes/u)).toBeNull();
		expect(sent).toMatchObject([
			{ baseRevision: 0, commands: [{ type: "widget.remove", id: "open" }] },
			{
				commands: [{ type: "widget.add", id: "open", tab: "main", at: { x: 0, y: 0, w: 4, h: 2 } }],
			},
			{ expectedRevision: 1, requestId: "u1:1:1" },
		]);
	});
});
