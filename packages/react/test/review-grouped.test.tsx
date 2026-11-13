import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { doc } from "./fake";
import { draftOf, editable, preview, removed } from "./review-fixture";

afterEach(cleanup);

/** Two edits to a widget someone else removed: moved, then resized. */
const gone = { id: "gone", title: "Hours per task" };
const refusal = (commandId: string) => ({
	commandId,
	body: { type: "widget.update" as const, id: "gone", title: "Hours per task" },
	issue: { code: "WIDGET_UNKNOWN", message: 'There is no widget "gone".' },
	widget: gone,
});

describe("a widget whose several changes no longer apply", () => {
	it("shows one card, and its Drop drops every one of them at once", async () => {
		const rebased: unknown[] = [];
		let current = preview({ head: 3, base: 2, refused: [refusal("c1"), refusal("c3")] });
		const client = editable({
			startDraft: () => Promise.resolve(draftOf(1, doc, [removed], 2)),
			previewDraft: () => Promise.resolve(current),
			rebaseDraft: (request) => {
				rebased.push(request);
				current = { ...current, base: 3, refused: [] };
				return Promise.resolve({ ...draftOf(2, doc, [removed], 2), baseVersion: 3 });
			},
		});
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		fireEvent.click(await screen.findByRole("button", { name: "Review and publish" }));
		const panel = await screen.findByRole("complementary", { name: "Review changes" });
		expect(await within(panel).findAllByRole("button", { name: "Drop this change" })).toHaveLength(
			1,
		);
		fireEvent.click(within(panel).getByRole("button", { name: "Drop this change" }));
		fireEvent.click(within(panel).getByRole("button", { name: /Drop it for good/u }));
		await expect
			.poll(() => rebased.at(-1))
			.toMatchObject({ dashboardId: "default:acme", head: 3, drop: ["c1", "c3"] });
	});
});
