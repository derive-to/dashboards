import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, DashboardList, type DashboardsClient, DashboardsProvider } from "../src/index";
import { doc, fakeClient } from "./fake";

afterEach(cleanup);

const draftOf = (dashboardId: string) => ({
	dashboardId,
	authorId: "u1",
	generation: 1,
	revision: 0,
	baseVersion: 0,
	doc,
	changes: [],
	steps: 0,
});

describe("a dashboard's life", () => {
	it("makes a new dashboard from the list, once per click, and opens it", async () => {
		const made: { title: string; requestId?: string }[] = [];
		const opened: string[] = [];
		const client: DashboardsClient = {
			...fakeClient([]),
			listDashboards: () =>
				Promise.resolve({
					dashboards: [{ id: "d1", title: "Ops", version: 2 }],
					can: { create: true },
				}),
			newDashboard: (request) => {
				made.push(request);
				return Promise.resolve(draftOf("d9"));
			},
		};
		render(
			<DashboardsProvider client={client} locale="en-US">
				<DashboardList
					onOpen={(id) => {
						opened.push(id);
					}}
				/>
			</DashboardsProvider>,
		);
		expect(await screen.findByRole("button", { name: "Ops" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "+ New dashboard" }));
		await expect.poll(() => opened).toEqual(["d9"]);
		expect(made.map((m) => [m.title, typeof m.requestId])).toEqual([
			["Untitled dashboard", "string"],
		]);
	});

	it("lists the built-in dashboards first, under their own heading", async () => {
		const client: DashboardsClient = {
			...fakeClient([]),
			listDashboards: () =>
				Promise.resolve({
					dashboards: [
						{ id: "d1", title: "Launch week", version: 1 },
						{ id: "default:publishing", title: "Publishing", version: 0 },
					],
					can: { create: false },
				}),
		};
		render(
			<DashboardsProvider client={client} locale="en-US">
				<DashboardList onOpen={() => null} />
			</DashboardsProvider>,
		);
		await screen.findByRole("button", { name: "Publishing" });
		const order = [...document.querySelectorAll(".dd-list h3, .dd-list-name")].map(
			(e) => e.textContent,
		);
		expect(order).toEqual(["Built in", "Publishing", "Made here", "Launch week"]);
	});

	it("opens the maker's unpublished dashboard straight into its draft", async () => {
		let started = 0;
		const client: DashboardsClient = {
			...fakeClient([]),
			getDashboard: (id) =>
				Promise.resolve({
					id,
					version: 0,
					document: doc,
					can: { edit: true, manage: false },
					unpublished: true,
				}),
			startDraft: (id) => {
				started += 1;
				return Promise.resolve(draftOf(id));
			},
		};
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="d9" />
			</DashboardsProvider>,
		);
		expect(await screen.findByText(/Only you see these changes/u)).toBeTruthy();
		expect(screen.getByRole("textbox", { name: "Dashboard title" })).toBeTruthy();
		expect(started).toBe(1);
	});

	it("lists versions in the History panel, and restores one after asking", async () => {
		const restored: unknown[] = [];
		const client: DashboardsClient = {
			...fakeClient([]),
			getDashboard: (id) =>
				Promise.resolve({
					id,
					version: 2,
					document: doc,
					can: { edit: true, manage: false },
				}),
			versions: () =>
				Promise.resolve({
					versions: [
						{ version: 2, author: { id: "u1" }, createdAt: "2026-11-12T10:00:00Z", basedOn: 1 },
						{ version: 1, author: { id: "u1" }, createdAt: "2026-11-11T10:00:00Z" },
					],
				}),
			version: () => Promise.resolve({ version: 1, document: doc }),
			restore: (request) => {
				restored.push(request);
				return Promise.resolve({ dashboardId: "d1", version: 3 });
			},
		};
		render(
			<DashboardsProvider client={client} locale="en-US" authorName={() => "Ada"}>
				<Dashboard id="d1" />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "History" }));
		expect(await screen.findByText("Version 1")).toBeTruthy();
		expect(screen.getByText("Current")).toBeTruthy();
		expect(screen.getAllByText(/· Ada$/u)).toHaveLength(2);
		fireEvent.click(screen.getByText("Version 1"));
		fireEvent.click(await screen.findByRole("button", { name: "Restore" }));
		expect(screen.getByText(/Restore version 1\? It becomes version 3/u)).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Restore as version 3" }));
		await expect.poll(() => restored).toMatchObject([{ dashboardId: "d1", version: 1 }]);
	});

	it("shows no Edit when the host says it is not editable, and tells the host about a publish", async () => {
		const published: unknown[] = [];
		const client: DashboardsClient = {
			...fakeClient([]),
			getDashboard: (id) =>
				Promise.resolve({
					id,
					version: 1,
					document: doc,
					can: { edit: true, manage: false },
				}),
			startDraft: (id) =>
				Promise.resolve({
					...draftOf(id),
					revision: 1,
					changes: [{ kind: "meta", title: { from: "Acme", to: "Ops" } }],
				}),
			previewDraft: () =>
				Promise.resolve({
					head: 1,
					revision: 1,
					base: 1,
					doc,
					changes: [{ kind: "meta", title: { from: "Acme", to: "Ops" } }],
					since: [],
					refused: [],
					overlaps: [],
				}),
			publishDraft: () => Promise.resolve({ dashboardId: "d1", version: 2 }),
		};
		const { unmount } = render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="d1" editable={false} />
			</DashboardsProvider>,
		);
		expect(await screen.findByText("Acme overview")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
		unmount();
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard
					id="d1"
					onPublish={(p) => {
						published.push(p);
					}}
				/>
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		fireEvent.click(await screen.findByRole("button", { name: "Review and publish" }));
		fireEvent.click(await screen.findByRole("button", { name: "Publish version 2" }));
		await expect.poll(() => published).toEqual([{ dashboardId: "d1", version: 2 }]);
	});
});
