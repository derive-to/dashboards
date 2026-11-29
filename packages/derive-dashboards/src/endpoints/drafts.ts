import { createDashEndpoint, type Doc, emptyDoc } from "@derive-to/dashboards-core";
import { bodies, parseWith } from "../body";
import { checkCommands, checkDocument, versionDoc } from "../checks";
import { servedAs, servedDraft } from "../dashboard-id";
import { editorOf, rowId, storeFor, targetOf } from "../editing";
import type { Runtime } from "../execute";
import { HttpError } from "../http";
import { dashboardResource } from "../owner";
import { userOf } from "../request";
import { editDashboard, editTenant } from "./access";

/**
 * A new dashboard's first document: empty, or a copy of a published version of another one,
 * read by the one rule for earlier versions (`versionDoc`) and with every query one the caller
 * may read, titled as they asked.
 */
async function firstDoc(
	rt: Runtime,
	request: Request,
	user: ReturnType<typeof userOf>,
	body: { title: string; from?: { dashboardId: string; version: number } },
): Promise<Doc> {
	if (body.from === undefined) return emptyDoc(body.title);
	const old = await versionDoc(rt, request, user, body.from);
	await checkDocument(
		rt,
		user.viewer,
		{ kind: "tenant" },
		{ restored: old.doc, current: undefined },
	);
	return { ...old.doc, meta: { ...old.doc.meta, title: body.title } };
}

/** Opening a draft of a dashboard, or of a new one. */
function startEndpoints(rt: Runtime) {
	return {
		startDraft: createDashEndpoint("/dashboards/draft/start", {
			method: "POST",
			access: editDashboard,
			parse: (input) => parseWith(bodies.dashboard, input),
			handler: async ({ body, principal, request }) => {
				const user = userOf(principal);
				const draft = await storeFor(rt, request).startDraft({
					...editorOf(user),
					target: await targetOf(rt, request, user, body.dashboardId),
				});
				return servedDraft(draft, body.dashboardId);
			},
		}),
		newDashboard: createDashEndpoint("/dashboards/new", {
			method: "POST",
			access: editTenant,
			parse: (input) => parseWith(bodies.newDashboard, input),
			handler: async ({ body, principal, request }) => {
				const user = userOf(principal);
				const doc = await firstDoc(rt, request, user, body);
				const draft = await storeFor(rt, request).startDraft({
					...editorOf(user),
					target: {
						create: doc,
						...(body.requestId === undefined ? {} : { requestId: body.requestId }),
					},
				});
				return servedDraft(draft);
			},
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
			const ids = body.commands.map((c) => c.commandId);
			const repeated = ids.find((cid, i) => ids.indexOf(cid) !== i);
			if (repeated !== undefined)
				throw new HttpError(
					400,
					"DUPLICATE_COMMAND_ID",
					`The command id "${repeated}" is used twice in one batch; give each command its own.`,
				);
			const resource = await dashboardResource(rt.options, request, user, body.dashboardId);
			await checkCommands(rt, user.viewer, resource, body.commands);
			const applied = await storeFor(rt, request).applyDraft({
				...editorOf(user),
				id: await rowId(rt, request, user, body.dashboardId),
				expectedRevision: body.expectedRevision,
				...(body.expectedGeneration === undefined
					? {}
					: { expectedGeneration: body.expectedGeneration }),
				commands: body.commands,
			});
			return { ...applied, draft: servedDraft(applied.draft, body.dashboardId) };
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
					...(body.expectedGeneration === undefined
						? {}
						: { expectedGeneration: body.expectedGeneration }),
					requestId: body.requestId,
					head: body.head,
				});
				return servedAs(published, body.dashboardId);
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
					...(body.expectedGeneration === undefined
						? {}
						: { expectedGeneration: body.expectedGeneration }),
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
