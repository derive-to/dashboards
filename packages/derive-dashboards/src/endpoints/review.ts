import { createDashEndpoint } from "@derive-to/dashboards-core";
import { bodies, parseWith } from "../body";
import { checkCommands, checkCommitted } from "../checks";
import { servedDraft } from "../dashboard-id";
import { editorOf, rebasedDraft, rowId, storeFor } from "../editing";
import type { Runtime } from "../execute";
import { dashboardResource } from "../owner";
import { userOf } from "../request";
import { editDashboard } from "./access";

/** Stepping back an edit, and seeing what publishing would do now. */
function stepEndpoints(rt: Runtime) {
	return {
		undoDraft: createDashEndpoint("/dashboards/draft/undo", {
			method: "POST",
			access: editDashboard,
			parse: (input) => parseWith(bodies.undo, input),
			handler: async ({ body, principal, request }) => {
				const user = userOf(principal);
				const back = await storeFor(rt, request).undo({
					...editorOf(user),
					id: await rowId(rt, request, user, body.dashboardId),
					expectedRevision: body.expectedRevision,
					...(body.expectedGeneration === undefined
						? {}
						: { expectedGeneration: body.expectedGeneration }),
				});
				return { ...back, draft: servedDraft(back.draft, body.dashboardId) };
			},
		}),
		previewDraft: createDashEndpoint("/dashboards/draft/preview", {
			method: "POST",
			access: editDashboard,
			parse: (input) => parseWith(bodies.dashboard, input),
			handler: async ({ body, principal, request }) => {
				const user = userOf(principal);
				return storeFor(rt, request).preview({
					...editorOf(user),
					id: await rowId(rt, request, user, body.dashboardId),
				});
			},
		}),
	};
}

/** Deciding the changes that no longer apply: each dropped, or its widget put back. */
function rebaseEndpoint(rt: Runtime) {
	return {
		rebaseDraft: createDashEndpoint("/dashboards/draft/rebase", {
			method: "POST",
			access: editDashboard,
			parse: (input) => parseWith(bodies.rebase, input),
			handler: async ({ body, principal, request }) => {
				const user = userOf(principal);
				const id = await rowId(rt, request, user, body.dashboardId);
				const store = storeFor(rt, request);
				const move = {
					...editorOf(user),
					id,
					expectedRevision: body.expectedRevision,
					...(body.expectedGeneration === undefined
						? {}
						: { expectedGeneration: body.expectedGeneration }),
					head: body.head,
					drop: body.drop ?? [],
					restore: body.restore ?? [],
				};
				// The draft as it would stand on the newer version changes nothing its author may
				// not read now, a change made before they lost access included: worked out first,
				// nothing written, then moved at the same generation, revision and head, so the
				// document written is the one checked.
				const next = await rebasedDraft(rt, request, move);
				if (next.restored.length > 0) {
					const resource = await dashboardResource(rt.options, request, user, body.dashboardId);
					await checkCommands(rt, user.viewer, resource, next.restored);
				}
				await checkCommitted(rt, user.viewer, { from: next.onto, to: next.doc });
				const rebased = await store.rebase({ ...move, expectedGeneration: next.generation });
				return servedDraft(rebased, body.dashboardId);
			},
		}),
	};
}

/**
 * Reviewing a draft before it goes live: stepping back an edit, seeing what publishing would
 * do now, and deciding the changes that no longer apply on a newer version.
 */
export function reviewEndpoints(rt: Runtime) {
	return { ...stepEndpoints(rt), ...rebaseEndpoint(rt) };
}
