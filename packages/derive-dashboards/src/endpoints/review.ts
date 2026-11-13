import { createDashEndpoint } from "@derive-dashboards/core";
import { bodies, parseWith } from "../body";
import { checkWidgets } from "../checks";
import { editorOf, rowId, storeFor } from "../editing";
import type { Runtime } from "../execute";
import { HttpError } from "../http";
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
				return storeFor(rt, request).undo({
					...editorOf(user),
					id: await rowId(rt, request, user, body.dashboardId),
					expectedRevision: body.expectedRevision,
				});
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
				const restore = body.restore ?? [];
				if (restore.length > 0) {
					// A widget put back is built again: its queries must be ones the editor may
					// read. The store puts back only the draft's own widgets, at the revision named,
					// so this checks exactly what comes back.
					const draft = await store.getDraft({ ...editorOf(user), id });
					if (draft?.revision !== body.expectedRevision)
						throw new HttpError(
							409,
							"DRAFT_CONFLICT",
							"The draft changed since this edit was made. Reload the draft and try again.",
						);
					const resource = await dashboardResource(rt.options, request, user, body.dashboardId);
					const widgets = restore.flatMap((w) => {
						const widget = draft.doc.widgets[w];
						return widget === undefined ? [] : [widget];
					});
					await checkWidgets(rt, user.viewer, resource, widgets);
				}
				return store.rebase({
					...editorOf(user),
					id,
					expectedRevision: body.expectedRevision,
					head: body.head,
					drop: body.drop ?? [],
					restore,
				});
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
