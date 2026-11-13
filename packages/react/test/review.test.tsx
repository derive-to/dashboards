import type { Doc } from "@derive-dashboards/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, DashboardsError, DashboardsProvider } from "../src/index";
import { doc } from "./fake";
import { draftOf, editable, preview, removed, show, without } from "./review-fixture";

afterEach(cleanup);

describe("editing, step by step", () => {
	it("counts changes, keeps a removed tile in place, undoes and redoes it, then reviews and publishes", async () => {
		const sent: unknown[] = [];
		const client = editable({
			applyDraft: (request) => {
				sent.push(request);
				return Promise.resolve({
					draft: draftOf(sent.length, without, [removed], 1),
					acknowledged: [],
				});
			},
			undoDraft: (request) => {
				sent.push(request);
				return Promise.resolve({
					draft: draftOf(sent.length, doc, [], 0),
					undone: [{ type: "widget.remove", id: "open" }],
				});
			},
			previewDraft: () => Promise.resolve(preview({ head: 2, base: 2, revision: 3 })),
			publishDraft: (request) => {
				sent.push(request);
				return Promise.resolve({ dashboardId: "default:acme", version: 3 });
			},
		});
		show(client);
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		expect(await screen.findByText("No changes yet")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Remove Open tasks" }));
		expect(await screen.findByText("1 change")).toBeTruthy();
		// The removed tile stays hatched where it was until publish.
		expect(screen.getByText("Removed")).toBeTruthy();
		fireEvent.keyDown(globalThis.window, { key: "z", metaKey: true });
		expect(await screen.findByText("Undid: removed “Open tasks”")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Redo" }));
		expect(await screen.findByText("1 change")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Review and publish" }));
		const panel = await screen.findByRole("complementary", { name: "Review changes" });
		expect(within(panel).getByText("Removed “Open tasks”")).toBeTruthy();
		fireEvent.click(within(panel).getByRole("button", { name: "Publish version 3" }));
		expect(await screen.findByText("Published version 3 · 1 change")).toBeTruthy();
		expect(sent).toMatchObject([
			{ commands: [{ type: "widget.remove", id: "open" }] },
			{ expectedRevision: 1 },
			{ commands: [{ type: "widget.remove", id: "open" }] },
			{ expectedRevision: 3, head: 2 },
		]);
	});
});

/** The draft as Ada left it: her renamed "Tasks done", which Grace has since removed. */
const withGone: Doc = {
	...without,
	widgets: { ...without.widgets, gone: { kind: "number", title: "Tasks done", queries: {} } },
};

describe("quick edits", () => {
	it("runs an Undo pressed while a save is on its way after it, against the saved draft", async () => {
		const undos: number[] = [];
		const client = editable({
			applyDraft: async () => {
				await new Promise((done) => {
					setTimeout(done, 30);
				});
				return { draft: draftOf(1, without, [removed], 1), acknowledged: [] };
			},
			undoDraft: (request) => {
				undos.push(request.expectedRevision);
				return Promise.resolve({
					draft: draftOf(2, doc, [], 0),
					undone: [{ type: "widget.remove", id: "open" }],
				});
			},
		});
		show(client);
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		fireEvent.click(await screen.findByRole("button", { name: "Remove Open tasks" }));
		fireEvent.keyDown(globalThis.window, { key: "z", metaKey: true });
		await expect.poll(() => undos).toEqual([1]);
		expect(screen.queryByText(/changed in another tab/u)).toBeNull();
	});
});

describe("publishing over a newer version", () => {
	const merged = preview({
		head: 3,
		base: 2,
		since: [{ kind: "widget.added", widget: "g", title: "Grace's tile" }],
		refused: [
			{
				commandId: "c1",
				body: { type: "widget.update", id: "gone", title: "Tasks done" },
				issue: { code: "WIDGET_UNKNOWN", message: 'There is no widget "gone".' },
				widget: { id: "gone", title: "Tasks done" },
			},
		],
		publishedBy: { author: { id: "u2", kind: "user" }, at: "2026-11-12T10:00:00Z" },
	});

	it("shows who published and what, and holds Publish until each refused change is decided", async () => {
		const rebased: unknown[] = [];
		let current = merged;
		const client = editable({
			// The draft still has the widget Grace removed, so it can be put back.
			startDraft: () => Promise.resolve(draftOf(1, withGone, [removed], 1)),
			previewDraft: () => Promise.resolve(current),
			rebaseDraft: (request) => {
				rebased.push(request);
				current = { ...merged, base: 3, refused: [] };
				return Promise.resolve({ ...draftOf(2, without, [removed], 1), baseVersion: 3 });
			},
		});
		render(
			<DashboardsProvider client={client} locale="en-US" authorName={() => "Grace"}>
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		fireEvent.click(await screen.findByRole("button", { name: "Review and publish" }));
		const panel = await screen.findByRole("complementary", { name: "Review changes" });
		expect(await within(panel).findByText(/Grace published version 3/u)).toBeTruthy();
		expect(within(panel).getByText("Added “Grace's tile”")).toBeTruthy();
		const publish = within(panel).getByRole("button", { name: "Publish version 4" });
		expect(publish.hasAttribute("disabled")).toBe(true);
		fireEvent.click(within(panel).getByRole("button", { name: "Put the widget back" }));
		await expect
			.poll(() => rebased)
			.toEqual([{ dashboardId: "default:acme", expectedRevision: 1, head: 3, restore: ["gone"] }]);
		await expect
			.poll(() =>
				within(panel).getByRole("button", { name: "Publish version 4" }).hasAttribute("disabled"),
			)
			.toBe(false);
	});

	it("warns of a widget both changed, lets Publish go ahead, and drops all of the person's changes to it at once", async () => {
		const rebased: unknown[] = [];
		const both = (commandId: string) => ({
			commandId,
			widget: { id: "open", title: "Open tasks" },
		});
		let current = preview({
			head: 3,
			base: 2,
			since: [{ kind: "widget.edited", widget: "open", title: "Open tasks", parts: ["title"] }],
			overlaps: [both("c1"), both("c2")],
			publishedBy: { author: { id: "u2", kind: "user" }, at: "2026-11-12T10:00:00Z" },
		});
		const client = editable({
			startDraft: () => Promise.resolve(draftOf(1, without, [removed], 1)),
			previewDraft: () => Promise.resolve(current),
			rebaseDraft: (request) => {
				rebased.push(request);
				current = { ...current, base: 3, since: [], overlaps: [] };
				return Promise.resolve({ ...draftOf(2, without, [removed], 1), baseVersion: 3 });
			},
		});
		render(
			<DashboardsProvider client={client} locale="en-US" authorName={() => "Grace"}>
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		fireEvent.click(await screen.findByRole("button", { name: "Review and publish" }));
		const panel = await screen.findByRole("complementary", { name: "Review changes" });
		expect(
			await within(panel).findByText(
				/also changed by Grace in version 3\. Yours applies on top\./u,
			),
		).toBeTruthy();
		// A warning, not a hold: Publish stays available.
		expect(
			within(panel).getByRole("button", { name: "Publish version 4" }).hasAttribute("disabled"),
		).toBe(false);
		fireEvent.click(within(panel).getByRole("button", { name: "Drop my 2 changes" }));
		await expect
			.poll(() => rebased)
			.toEqual([{ dashboardId: "default:acme", expectedRevision: 1, head: 3, drop: ["c1", "c2"] }]);
		await expect.poll(() => within(panel).queryByText(/also changed by/u)).toBeNull();
	});

	it("refreshes in place, without publishing, when another version came during the review", async () => {
		let head = 2;
		const client = editable({
			startDraft: () => Promise.resolve(draftOf(1, without, [removed], 1)),
			previewDraft: () => Promise.resolve(preview({ head, base: 2 })),
			publishDraft: () => {
				head = 4;
				return Promise.reject(new DashboardsError(409, { code: "HEAD_MOVED", message: "moved" }));
			},
		});
		show(client);
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		fireEvent.click(await screen.findByRole("button", { name: "Review and publish" }));
		const panel = await screen.findByRole("complementary", { name: "Review changes" });
		fireEvent.click(await within(panel).findByRole("button", { name: "Publish version 3" }));
		expect(await within(panel).findByText(/published version 4 just now/u)).toBeTruthy();
		expect(within(panel).getByRole("button", { name: "Publish version 5" })).toBeTruthy();
	});
});
