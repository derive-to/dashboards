import {
	type CommandBody,
	type Doc,
	type DraftResponse,
	diffDocs,
	reduceAll,
	type TileLine,
	type TilesRequest,
} from "@derive-to/dashboards-core";
import type { DashboardsClient } from "../src/index";
import { doc as base, fakeClient, receipt } from "./fake";

/** Every tile answers one row with one number, under its own id. */
async function* answer(request: TilesRequest): AsyncGenerator<TileLine> {
	await Promise.resolve();
	for (const [i, tile] of request.tiles.entries())
		yield {
			i,
			ok: true,
			result: {
				widgetId: tile.widgetId,
				columns: [{ id: "m1", role: "measure", label: "Count", type: "int" }],
				rows: [[{ t: "int", v: "7" }]],
				status: "complete",
				receipt,
			},
		};
	yield { done: true };
}

/**
 * A client whose draft is the real reducer over `start`: each apply reduces the commands, and
 * the draft's changes are the real diff, and Undo steps back the last apply. It records every
 * tiles request and every apply still in the draft.
 */
export function draftClient(start: Doc = base) {
	const tiles: TilesRequest[] = [];
	const applied: CommandBody[][] = [];
	let now: Doc = start;
	const before: Doc[] = [];
	const draft = (): DraftResponse => ({
		dashboardId: "default:acme",
		authorId: "u1",
		generation: 1,
		revision: applied.length,
		baseVersion: 1,
		doc: now,
		changes: diffDocs(start, now),
		steps: applied.length,
	});
	const client: DashboardsClient = {
		...fakeClient([]),
		getDashboard: (id) =>
			Promise.resolve({ id, version: 1, document: start, can: { edit: true, manage: false } }),
		tiles: (request) => {
			tiles.push(request);
			return answer(request);
		},
		startDraft: () => Promise.resolve(draft()),
		applyDraft: (request) => {
			const outcome = reduceAll(now, request.commands);
			if (!outcome.ok) return Promise.reject(new Error(outcome.issue.message));
			before.push(now);
			now = outcome.doc;
			applied.push([...request.commands]);
			return Promise.resolve({ draft: draft(), acknowledged: [] });
		},
		undoDraft: ({ count = 1 }) => {
			now = before.at(-count) ?? start;
			before.splice(-count);
			const undone = applied.splice(-count).flat();
			return Promise.resolve({ draft: draft(), undone });
		},
		draftSteps: () => Promise.resolve({ steps: applied.map((commands) => ({ commands })) }),
	};
	return { client, tiles, applied };
}
