import { createDashEndpoint, emptyDoc } from "@derive-dashboards/core";
import { parseCommands } from "@derive-dashboards/core/schema";
import { bodies, parseWith } from "../body";
import { checkCommands, editorOf, rowId, storeFor, targetOf } from "../editing";
import type { Runtime } from "../execute";
import { HttpError } from "../http";
import { dashboardResource } from "../owner";
import { userOf } from "../request";
import { editDashboard, editTenant } from "./access";

/** Opening a draft of a dashboard, or of a new one. */
function startEndpoints(rt: Runtime) {
	return {
		startDraft: createDashEndpoint("/dashboards/draft/start", {
			method: "POST",
			access: editDashboard,
			parse: (input) => parseWith(bodies.dashboard, input),
			handler: ({ body, principal, request }) =>
				storeFor(rt, request).startDraft({
					...editorOf(userOf(principal)),
					target: targetOf(rt, body.dashboardId),
				}),
		}),
		newDashboard: createDashEndpoint("/dashboards/new", {
			method: "POST",
			access: editTenant,
			parse: (input) => parseWith(bodies.newDashboard, input),
			handler: ({ body, principal, request }) =>
				storeFor(rt, request).startDraft({
					...editorOf(userOf(principal)),
					target: {
						create: emptyDoc(body.title),
						...(body.requestId === undefined ? {} : { requestId: body.requestId }),
					},
				}),
		}),
	};
}

/** Applying a batch of commands to the editor's open draft. */
function applyEndpoint(rt: Runtime) {
	return createDashEndpoint("/dashboards/draft/apply", {
		method: "POST",
		access: editDashboard,
		parse: (input) => parseWith(bodies.applyDraft, input),
		handler: async ({ body, principal, request }) => {
			const user = userOf(principal);
			const parsed = parseCommands(body.commands);
			if (!parsed.ok)
				throw new HttpError(400, "EDIT_REFUSED", "An edit is not well formed.", parsed.issues);
			const resource = await dashboardResource(rt.options, request, user, body.dashboardId);
			await checkCommands(rt, user.viewer, resource, parsed.commands);
			return storeFor(rt, request).applyDraft({
				...editorOf(user),
				id: await rowId(rt, request, user, body.dashboardId),
				baseRevision: body.baseRevision,
				commands: parsed.commands,
			});
		},
	});
}

/** Publishing the draft as the next version, or dropping it. */
function closeEndpoints(rt: Runtime) {
	return {
		publishDraft: createDashEndpoint("/dashboards/draft/publish", {
			method: "POST",
			access: editDashboard,
			parse: (input) => parseWith(bodies.publishDraft, input),
			handler: async ({ body, principal, request }) => {
				const user = userOf(principal);
				const editor = editorOf(user);
				const published = await storeFor(rt, request).publish({
					...editor,
					id: await rowId(rt, request, user, body.dashboardId),
					expectedRevision: body.expectedRevision,
					requestId: body.requestId,
				});
				await rt.cache?.invalidate(editor.tenant);
				return published;
			},
		}),
		discardDraft: createDashEndpoint("/dashboards/draft/discard", {
			method: "POST",
			access: editDashboard,
			parse: (input) => parseWith(bodies.discardDraft, input),
			handler: async ({ body, principal, request }) => {
				const user = userOf(principal);
				const { removed } = await storeFor(rt, request).discardDraft({
					...editorOf(user),
					id: await rowId(rt, request, user, body.dashboardId),
					expectedRevision: body.expectedRevision,
				});
				return { discarded: true as const, removed };
			},
		}),
	};
}

/** Starting, editing, publishing and discarding a draft; and making a new dashboard. */
export function draftEndpoints(rt: Runtime) {
	return { ...startEndpoints(rt), applyDraft: applyEndpoint(rt), ...closeEndpoints(rt) };
}
