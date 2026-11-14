import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { doc } from "./fake";
import { draftOf, editable, preview, removed, renamed } from "./review-fixture";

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
