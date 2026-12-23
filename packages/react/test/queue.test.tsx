import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, DashboardsError, DashboardsProvider } from "../src/index";
import { doc } from "./fake";
import { draftOf, editable, removed, without } from "./review-fixture";

afterEach(cleanup);

/** Answers in turn: the first call gets the first answer, the next the next. */
function inTurn<T>(answers: readonly (() => Promise<T>)[]) {
	let at = 0;
	return () => {
		const answer = answers[Math.min(at, answers.length - 1)];
		at += 1;
		return answer === undefined ? Promise.reject(new Error("no answer")) : answer();
	};
}

describe("the edit queue", () => {
	it("keeps an edit through a conflict whose reload also failed", async () => {
		const applies: number[] = [];
		// The first start opens the draft; the reload after the conflict fails.
		const start = inTurn([
			() => Promise.resolve(draftOf(0, doc, [], 0)),
			() => Promise.reject(new Error("offline")),
		]);
		const apply = inTurn([
			() => Promise.reject(new DashboardsError(409, { code: "DRAFT_CONFLICT", message: "moved" })),
			() => Promise.resolve({ draft: draftOf(1, without, [removed], 1), acknowledged: [] }),
		]);
		const client = editable({
			startDraft: start,
			applyDraft: (request) => {
				applies.push(request.expectedRevision);
				return apply();
			},
		});
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		fireEvent.click(await screen.findByRole("button", { name: "Remove Open tasks" }));
		// The edit is kept, and sent again when asked.
		fireEvent.click(await screen.findByRole("button", { name: "Retry save" }));
		await expect.poll(() => applies.length).toBe(2);
		expect(await screen.findByText("1 change")).toBeTruthy();
	});
});
