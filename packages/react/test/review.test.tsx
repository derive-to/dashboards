import type { DashboardResponse, Doc } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
	Dashboard,
	type DashboardHeaderProps,
	DashboardsError,
	DashboardsProvider,
	useDashboardEditor,
} from "../src/index";
import { ENGLISH } from "../src/messages";
import { doc } from "./fake";
import { draftOf, editable, preview, removed, renamed, show, without } from "./review-fixture";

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

describe("what a publish leaves on screen", () => {
	it("is the draft until the version it became is read, and a count of what the review showed", async () => {
		const reads: ((read: DashboardResponse) => void)[] = [];
		const read = (version: number, document: Doc) => ({
			id: "default:acme",
			version,
			document,
			can: { edit: true, manage: false },
		});
		const client = editable({
			getDashboard: () => {
				const next = Promise.withResolvers<DashboardResponse>();
				reads.push(next.resolve);
				return next.promise;
			},
			startDraft: () => Promise.resolve(draftOf(1, without, [removed], 1)),
			// Another tab of the same person has renamed a widget in this draft since it was read here.
			previewDraft: () =>
				Promise.resolve(
					preview({
						changes: [
							removed,
							{ kind: "widget.edited", widget: "revenue", title: "Sales", parts: ["title"] },
						],
					}),
				),
			publishDraft: () => Promise.resolve({ dashboardId: "default:acme", version: 3 }),
		});
		show(client);
		await waitFor(() => {
			expect(reads).toHaveLength(1);
		});
		reads[0]?.(read(2, doc));
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		fireEvent.click(await screen.findByRole("button", { name: "Review and publish" }));
		fireEvent.click(await screen.findByRole("button", { name: "Publish version 1" }));
		await waitFor(() => {
			expect(reads).toHaveLength(2);
		});
		// Still the draft: the reader's page would show version 2, with the widget taken away.
		expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
		reads[1]?.(read(3, without));
		expect(await screen.findByText("Published version 3 · 2 changes")).toBeTruthy();
		expect(screen.queryByText("Open tasks")).toBeNull();
		expect(reads).toHaveLength(2);
	});
});

describe("a dashboard someone deleted meanwhile", () => {
	it("is said to be gone on Edit", async () => {
		const client = editable({
			startDraft: () => {
				client.getDashboard = () =>
					Promise.reject(new DashboardsError(404, { code: "NOT_FOUND", message: "Gone." }));
				return Promise.reject(
					new DashboardsError(403, { code: "FORBIDDEN", message: "Not yours." }),
				);
			},
		});
		show(client);
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		expect(await screen.findByText(ENGLISH.dashboardMissing)).toBeTruthy();
	});

	it("closes its draft on Discard, and says the dashboard is not there", async () => {
		const client = editable({
			startDraft: () => Promise.resolve(draftOf(1, without, [removed], 1)),
			discardDraft: () => {
				client.getDashboard = () =>
					Promise.reject(new DashboardsError(404, { code: "NOT_FOUND", message: "Gone." }));
				return Promise.reject(
					new DashboardsError(403, { code: "FORBIDDEN", message: "Not yours." }),
				);
			},
		});
		show(client);
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
		fireEvent.click(await screen.findByRole("button", { name: ENGLISH.discardConfirm }));
		expect(await screen.findByText(ENGLISH.dashboardMissing)).toBeTruthy();
	});
});

describe("publishing from the page around it", () => {
	const drawn = (head: number) => {
		const published: number[] = [];
		const results: boolean[] = [];
		const client = editable({
			applyDraft: () =>
				Promise.resolve({ draft: draftOf(1, without, [removed], 1), acknowledged: [] }),
			previewDraft: () => Promise.resolve(preview({ head, base: 2, revision: 1 })),
			publishDraft: ({ head: on }) => {
				published.push(on);
				return Promise.resolve({ dashboardId: "default:acme", version: on + 1 });
			},
		});
		const Header = ({ dashboardId, editor }: DashboardHeaderProps) => (
			<button
				type="button"
				disabled={useDashboardEditor(dashboardId, (state) => state.changes.length) === 0}
				onClick={() => {
					void (async () => {
						results.push(await editor.publish());
					})();
				}}
			>
				Save
			</button>
		);
		render(
			<DashboardsProvider client={client}>
				<Dashboard id="default:acme" header={Header} startEditing />
			</DashboardsProvider>,
		);
		return { published, results };
	};
	const saveOne = async () => {
		fireEvent.click(await screen.findByRole("button", { name: "Remove Open tasks" }));
		const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save" });
		await expect.poll(() => save.disabled).toBe(false);
		fireEvent.click(save);
	};

	it("publishes a draft that leaves nothing to decide", async () => {
		const { published, results } = drawn(2);
		await saveOne();
		await expect.poll(() => results).toEqual([true]);
		expect(published).toEqual([2]);
	});

	it("opens the review where someone else published since", async () => {
		const { published, results } = drawn(3);
		await saveOne();
		await expect.poll(() => results).toEqual([false]);
		expect(published).toEqual([]);
		expect(await screen.findByRole("complementary", { name: "Review changes" })).toBeTruthy();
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

	it("warns of a widget both changed with both titles, keeps the warning through another decision, and keeps theirs in one action", async () => {
		const rebased: unknown[] = [];
		const mine = renamed(doc, "open", "Mine");
		let current = preview({
			head: 3,
			base: 2,
			doc: mine,
			since: [{ kind: "widget.edited", widget: "open", title: "Open tasks", parts: ["title"] }],
			overlaps: [
				{ commandId: "c2", widget: { id: "open", title: "Open tasks" }, parts: ["title"] },
			],
			refused: merged.refused,
			publishedBy: { author: { id: "u2", kind: "user" }, at: "2026-11-12T10:00:00Z" },
		});
		const client = editable({
			startDraft: () => Promise.resolve(draftOf(1, mine, [removed], 1)),
			previewDraft: () => Promise.resolve(current),
			rebaseDraft: (request) => {
				rebased.push(request);
				// Moved onto version 3: the server has nothing left to say about version 3's changes.
				current = { ...current, base: 3, since: [], overlaps: [], refused: [] };
				return Promise.resolve({
					...draftOf(rebased.length + 1, mine, [removed], 1),
					baseVersion: 3,
				});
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
		const warning =
			/Grace changed its title in version 3, and so did you\. Yours applies on top\./u;
		expect(await within(panel).findByText(warning)).toBeTruthy();
		expect(within(panel).getByText("Theirs: “Open tasks”. Yours: “Mine”.")).toBeTruthy();
		// Deciding the change that no longer applies leaves the warning and the news in view.
		// It asks once more, in the button: a drop cannot be undone.
		fireEvent.click(within(panel).getByRole("button", { name: "Drop this change" }));
		expect(rebased).toEqual([]);
		fireEvent.click(within(panel).getByRole("button", { name: /Drop your change/u }));
		await expect.poll(() => rebased.length).toBe(1);
		await expect.poll(() => within(panel).queryByText("Drop this change")).toBeNull();
		expect(within(panel).getByText(warning)).toBeTruthy();
		expect(within(panel).getByText(/Grace published version 3/u)).toBeTruthy();
		// A warning, not a hold: Publish is available.
		expect(
			within(panel).getByRole("button", { name: "Publish version 4" }).hasAttribute("disabled"),
		).toBe(false);
		// The panel takes the next decision once the first one's draft is read, however long that takes.
		const keep = within(panel).getByRole("button", { name: "Keep theirs" });
		await expect.poll(() => keep.getAttribute("aria-disabled")).toBe("false");
		fireEvent.click(keep);
		fireEvent.click(within(panel).getByRole("button", { name: /Drop your change/u }));
		await expect
			.poll(() => rebased.at(-1))
			.toEqual({ dashboardId: "default:acme", expectedRevision: 2, head: 3, drop: ["c2"] });
		await expect.poll(() => within(panel).queryByText(warning)).toBeNull();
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
