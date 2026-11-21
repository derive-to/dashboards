import type { Doc, Draft } from "@derive-to/dashboards-core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { doc } from "./fake";
import { draftOf, editable, preview, removed, renamed } from "./review-fixture";

afterEach(cleanup);

/**
 * A rebase that records each request and calls `moved`; the first is held until `land`, the
 * rest answer at once, each with the next revision.
 */
function holding(rebased: unknown[], shown: Doc, moved: () => void) {
	const answer = (revision: number) => ({
		...draftOf(revision, shown, [removed], 1),
		baseVersion: 3,
	});
	let release: ((draft: Draft) => void) | undefined;
	const first = new Promise<Draft>((resolve) => {
		release = resolve;
	});
	const rebase = (request: unknown): Promise<Draft> => {
		rebased.push(request);
		moved();
		return rebased.length === 1 ? first : Promise.resolve(answer(rebased.length + 1));
	};
	return { rebase, land: () => release?.(answer(2)) };
}

describe("deciding changes in the review", () => {
	it("sends no second decision while the first one's rebase is on its way, then sends it on the draft that rebase returned", async () => {
		const rebased: unknown[] = [];
		const mine = renamed(doc, "open", "Mine");
		const refusal = { commandId: "c1", body: { type: "widget.remove", id: "gone" } } as const;
		let current = preview({
			head: 3,
			base: 2,
			doc: mine,
			overlaps: [
				{ commandId: "c2", widget: { id: "open", title: "Open tasks" }, parts: ["title"] },
			],
			refused: [
				{
					...refusal,
					widget: { id: "gone", title: "Gone" },
					issue: { code: "WIDGET_UNKNOWN", message: "gone" },
				},
			],
		});
		let reads = 0;
		const held = holding(rebased, mine, () => {
			current = { ...current, base: 3, refused: [] };
		});
		const client = editable({
			startDraft: () => Promise.resolve(draftOf(1, mine, [removed], 1)),
			previewDraft: () => {
				reads += 1;
				return Promise.resolve(current);
			},
			rebaseDraft: held.rebase,
		});
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		fireEvent.click(await screen.findByRole("button", { name: "Review and publish" }));
		const panel = await screen.findByRole("complementary", { name: "Review changes" });
		const keep = await within(panel).findByRole("button", { name: "Keep theirs" });
		fireEvent.click(within(panel).getByRole("button", { name: "Drop this change" }));
		fireEvent.click(within(panel).getByRole("button", { name: /Drop it for good/u }));
		// Pressed at once, before the first decision's draft has come back.
		fireEvent.click(keep);
		fireEvent.click(keep);
		await expect.poll(() => rebased.length).toBe(1);
		expect(keep.getAttribute("aria-disabled")).toBe("true");
		const before = reads;
		held.land();
		await expect.poll(() => keep.getAttribute("aria-disabled")).toBe("false");
		// The review reads the draft the decision left once, and is then settled: nothing more
		// comes to hold the next press back.
		await act(
			() =>
				new Promise<void>((resolve) => {
					setTimeout(resolve, 50);
				}),
		);
		expect(reads).toBe(before + 1);
		expect(keep.getAttribute("aria-disabled")).toBe("false");
		expect(rebased).toHaveLength(1);
		fireEvent.click(keep);
		fireEvent.click(within(panel).getByRole("button", { name: /Drop it for good/u }));
		await expect
			.poll(() => rebased.at(-1))
			.toEqual({ dashboardId: "default:acme", expectedRevision: 2, head: 3, drop: ["c2"] });
	});
});
