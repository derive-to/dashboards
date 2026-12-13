import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, assert, describe, expect, it } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { doc } from "./fake";
import { draftOf, editable, preview, removed, renamed, show } from "./review-fixture";

afterEach(cleanup);

/** A draft over a newer version: a widget both changed, and one change that no longer applies. */
describe("the warning that both changed a widget", () => {
	it("stays through Put the widget back, and after the review is closed and opened again", async () => {
		const mine = renamed(doc, "open", "Mine");
		let current = preview({
			head: 3,
			base: 2,
			doc: mine,
			since: [{ kind: "widget.edited", widget: "open", title: "Open tasks", parts: ["title"] }],
			overlaps: [
				{ commandId: "c2", widget: { id: "open", title: "Open tasks" }, parts: ["title"] },
			],
			refused: [
				{
					commandId: "c1",
					body: { type: "widget.update", id: "open", title: "Mine" },
					issue: { code: "WIDGET_UNKNOWN", message: 'There is no widget "open".' },
					widget: { id: "open", title: "Open tasks" },
				},
			],
			publishedBy: { author: { id: "u2", kind: "user" }, at: "2026-11-12T10:00:00Z" },
		});
		const client = editable({
			startDraft: () => Promise.resolve(draftOf(1, mine, [removed], 1)),
			previewDraft: () => Promise.resolve(current),
			rebaseDraft: () => {
				// On version 3 now: the server says nothing more about version 3's changes.
				current = { ...current, base: 3, since: [], overlaps: [], refused: [] };
				return Promise.resolve({ ...draftOf(2, mine, [removed], 1), baseVersion: 3 });
			},
		});
		render(
			<DashboardsProvider client={client} locale="en-US" authorName={() => "Grace"}>
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		fireEvent.click(await screen.findByRole("button", { name: "Review and publish" }));
		let panel = await screen.findByRole("complementary", { name: "Review changes" });
		fireEvent.click(await within(panel).findByRole("button", { name: "Put the widget back" }));
		await expect
			.poll(() => within(panel).queryByRole("button", { name: "Put the widget back" }))
			.toBeNull();
		expect(within(panel).getByRole("button", { name: "Keep theirs" })).toBeTruthy();
		fireEvent.click(within(panel).getByRole("button", { name: "Close" }));
		fireEvent.click(await screen.findByRole("button", { name: "Review and publish" }));
		panel = await screen.findByRole("complementary", { name: "Review changes" });
		expect(await within(panel).findByRole("button", { name: "Keep theirs" })).toBeTruthy();
	});
});

it("confirms linked edits together and honors a fresh review after Undo", async () => {
	const rebased: unknown[] = [];
	let current = preview({
		head: 3,
		base: 2,
		generation: 1,
		overlaps: [
			{
				commandId: "replace",
				widget: { id: "revenue", title: "Revenue" },
				parts: ["query"],
				dropWith: [{ commandId: "select", parts: ["display"] }],
			},
			{ commandId: "rename", widget: { id: "byStatus", title: "By status" }, parts: ["title"] },
		],
	});
	const client = editable({
		startDraft: () => Promise.resolve(draftOf(1, doc, [removed], 1)),
		previewDraft: () => Promise.resolve(current),
		rebaseDraft: (request) => {
			rebased.push(request);
			current = preview({
				head: 3,
				base: 3,
				generation: 1,
				revision: 2,
				overlaps: current.overlaps.slice(1),
			});
			return Promise.resolve({ ...draftOf(2, doc, [removed], 1), baseVersion: 3 });
		},
	});
	show(client);
	fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
	const review = async () => {
		fireEvent.click(await screen.findByRole("button", { name: "Review and publish" }));
		return within(await screen.findByRole("complementary", { name: "Review changes" }));
	};
	const panel = await review();
	expect(await panel.findByText(/Keeping theirs also drops/u)).toBeTruthy();
	const [first] = panel.getAllByRole("button", { name: "Keep theirs" });
	assert.isDefined(first);
	fireEvent.click(first);
	expect(rebased).toEqual([]);
	fireEvent.click(panel.getByRole("button", { name: /Drop it for good/u }));
	await expect
		.poll(() => rebased)
		.toEqual([
			{
				dashboardId: "default:acme",
				head: 3,
				expectedRevision: 1,
				expectedGeneration: 1,
				drop: ["replace", "select"],
			},
		]);
	await expect.poll(() => panel.queryAllByRole("button", { name: "Keep theirs" })).toHaveLength(1);
	fireEvent.click(panel.getByRole("button", { name: "Close" }));
	current = preview({ head: 3, base: 3, generation: 1, revision: 3 });
	const fresh = await review();
	await fresh.findByRole("button", { name: /Publish version/u });
	expect(fresh.queryByRole("button", { name: "Keep theirs" })).toBeNull();
});
