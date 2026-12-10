import type { Note, TilesRequest } from "@derive-to/dashboards-core";
import { act, cleanup, render } from "@testing-library/react";
import * as fc from "fast-check";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it } from "vitest";
import { DashboardsError } from "../src/errors";
import {
	Dashboard,
	type DashboardShell,
	type DashboardsClient,
	DashboardsProvider,
} from "../src/index";
import { doc, fakeClient } from "./fake";

afterEach(cleanup);

const shell: DashboardShell = {
	tabs: doc.tabs,
	widgets: Object.fromEntries(
		Object.entries(doc.widgets).map(([id, w]) => [id, { kind: w.kind, title: w.title }]),
	),
};

const OUTCOMES = ["ok", "slow", "server", "forbidden", "missing", "network"] as const;
type Outcome = (typeof OUTCOMES)[number];

const turn = (ms: number) =>
	new Promise((resolve) => {
		setTimeout(resolve, ms);
	});

const failureOf = (outcome: Outcome): Error => {
	if (outcome === "server") return new DashboardsError(500, { code: "SERVER", message: "down" });
	if (outcome === "forbidden")
		return new DashboardsError(403, { code: "FORBIDDEN", message: "no" });
	if (outcome === "missing")
		return new DashboardsError(404, { code: "NOT_FOUND", message: "gone" });
	return new TypeError("fetch failed");
};

/** A read that answers, answers late, or fails as `outcome` says. */
async function answerAs<T>(outcome: Outcome, value: () => Promise<T>): Promise<T> {
	if (outcome === "ok") return value();
	await turn(outcome === "slow" ? 30 : 5);
	if (outcome === "slow") return value();
	throw failureOf(outcome);
}

/** The document reads, late or not. */
const READS: ReadonlySet<Outcome> = new Set(["ok", "slow"]);

/** A board with a shell whose document and notes reads meet these outcomes, once settled. */
async function settled(document: Outcome, notes: Outcome) {
	const calls: TilesRequest[] = [];
	const base = fakeClient(calls);
	const client: DashboardsClient = {
		...base,
		getDashboard: (id) => answerAs(document, () => base.getDashboard(id)),
		listNotes: () => answerAs(notes, () => Promise.resolve({ notes: [] as Note[] })),
	};
	const view = render(
		<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, errorRetryCount: 0 }}>
			<DashboardsProvider client={client} locale="en-US" notes>
				<Dashboard id="acme" editable={false} shell={shell} />
			</DashboardsProvider>
		</SWRConfig>,
	);
	await act(() => turn(120));
	const root = view.container;
	const drawn = root.querySelector(".dd-board") !== null && calls.length > 0;
	// A failed read says why: an alert, or that the dashboard is not here.
	const explained =
		root.querySelector('[role="alert"]') !== null ||
		(root.textContent ?? "").includes("isn't here");
	const result = {
		stuck:
			root.querySelector('.dd-board[aria-busy="true"]') !== null ||
			root.querySelector('p.dd-sr[role="status"]') !== null,
		drawn,
		/** The board drew, or said why it cannot. */
		answered: drawn || explained,
		askedOnFailure: !READS.has(document) && calls.length > 0,
	};
	view.unmount();
	return result;
}

describe("a board with a shell under faults", () => {
	it("never stays in its shell: it draws the dashboard, or says why it cannot, and asks no tile on a failed read", async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.constantFrom(...OUTCOMES),
				fc.constantFrom(...OUTCOMES),
				async (document, notes) => {
					const board = await settled(document, notes);
					expect(board.stuck).toBe(false);
					// The document read: the board draws and asks for its tiles, whatever the notes did.
					expect(board.drawn).toBe(READS.has(document));
					// A failed read says why, and asks for no tile.
					expect(board.answered).toBe(true);
					expect(board.askedOnFailure).toBe(false);
				},
			),
			{ numRuns: 36, seed: 20261210 },
		);
	});
});
