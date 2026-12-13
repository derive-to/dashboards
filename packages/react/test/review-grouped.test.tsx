import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { doc } from "./fake";
import { draftOf, editable, preview, removed, show } from "./review-fixture";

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

async function reviewTwo(removedFirst: boolean) {
	const requests: unknown[] = [];
	const refused = ["open", "revenue"].map((id, i) => ({
		commandId: id,
		widget: { id, title: doc.widgets[id]?.title ?? id },
		body: { type: "widget.update" as const, id, title: "Changed" },
		issue:
			removedFirst && i === 0
				? { code: "WIDGET_UNKNOWN", message: "Gone" }
				: { code: "DISPLAY_INVALID", message: "The chosen measure changed." },
	}));
	let current = preview({ head: 3, base: 2, generation: 1, refused });
	show(
		editable({
			startDraft: () => Promise.resolve(draftOf(1, doc, [removed], 2)),
			previewDraft: () => Promise.resolve(current),
			rebaseDraft: (request) => {
				requests.push(request);
				current = preview({ head: 3, base: 3, revision: 2 });
				return Promise.resolve({ ...draftOf(2, doc, [removed], 1), baseVersion: 3 });
			},
		}),
	);
	fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
	fireEvent.click(await screen.findByRole("button", { name: "Review and publish" }));
	const panel = within(await screen.findByRole("complementary", { name: "Review changes" }));
	await panel.findAllByText(/The chosen measure changed/u);
	expect(panel.queryByRole("button", { name: "Put the widget back" })).toBeNull();
	const confirm = async (name: string, restore: string[], drop: string[]) => {
		fireEvent.click(panel.getByRole("button", { name }));
		expect(requests).toEqual([]);
		fireEvent.click(panel.getByRole("button", { name: /Confirm changes/u }));
		await expect
			.poll(() => requests)
			.toEqual([
				{
					dashboardId: "default:acme",
					head: 3,
					expectedRevision: 1,
					expectedGeneration: 1,
					restore,
					drop,
				},
			]);
	};
	return { panel, confirm };
}
it("drops two invalid selections in one decision with no offer to restore existing widgets", async () => {
	const { panel, confirm } = await reviewTwo(false);
	expect(panel.queryAllByRole("checkbox")).toHaveLength(0);
	await confirm("Drop 2 changes", [], ["open", "revenue"]);
});
it("puts a widget back while dropping the other invalid change", async () => {
	const { panel, confirm } = await reviewTwo(true);
	expect(panel.queryAllByRole("checkbox")).toHaveLength(1);
	fireEvent.click(panel.getByRole("checkbox", { name: /Put the widget back/u }));
	await confirm("Restore 1 widget and drop 1 change", ["open"], ["revenue"]);
});
