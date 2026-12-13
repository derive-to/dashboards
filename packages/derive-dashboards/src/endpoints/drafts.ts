import { canonical, createDashEndpoint, type Doc, newDoc } from "@derive-to/dashboards-core";
import { bodies, parseWith } from "../body";
import { sha256 } from "../cache";
import { checkCommands, checkCommitted, checkDocument, versionDoc } from "../checks";
import { servedAs, servedDraft } from "../dashboard-id";
import { committedOver, editorOf, rowId, storeFor, targetOf } from "../editing";
import type { Runtime } from "../execute";
import { HttpError } from "../http";
import { dashboardResource } from "../owner";
import { userOf } from "../request";
import type { NewDraft } from "../store/drafts";
import { expectHead } from "../store/review";
import { expectDraftGeneration, expectDraftRevision } from "../store/rows";
import { editDashboard, editTenant } from "./access";

/**
 * A new dashboard's first document: empty, or a copy of a published version of another one,
 * read by the one rule for earlier versions (`versionDoc`) and with every query one the caller
 * may read, titled as they asked.
 */
async function newDraft(
	rt: Runtime,
	request: Request,
	user: ReturnType<typeof userOf>,
	body: { title: string; requestId?: string; from?: { dashboardId: string; version: number } },
): Promise<NewDraft> {
	const receipt =
		body.requestId === undefined
			? {}
			: { requestId: body.requestId, requestDigest: `new:${await sha256(canonical(body))}` };
	if (body.from === undefined) return { ...receipt, create: newDoc(body.title) };
	const old = await versionDoc(rt, request, user, body.from);
	await checkDocument(
		rt,
		user.viewer,
		{ kind: "tenant" },
		{ restored: old.doc, current: undefined },
	);
	const titled = (doc: Doc) => ({ ...doc, meta: { ...doc.meta, title: body.title } });
	return {
		...receipt,
		create: titled(old.doc),
		...(old.source && { original: titled(old.source) }),
	};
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
				const draft = await storeFor(rt, request).startDraft({
					...editorOf(user),
					target: await newDraft(rt, request, user, body),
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

/** What a publish names: the dashboard, and the draft and version its author reviewed. */
type Publishing = {
	dashboardId: string;
	expectedGeneration?: number | undefined;
	expectedRevision: number;
	head: number;
};

/** What publishing the editor's open draft would do now; none when they have no open draft. */
async function openPreview(
	rt: Runtime,
	request: Request,
	editor: Parameters<ReturnType<typeof storeFor>["preview"]>[0],
) {
	try {
		return await storeFor(rt, request).preview(editor);
	} catch (error) {
		if (error instanceof HttpError && error.code === "DRAFT_CLOSED") return;
		throw error;
	}
}

/**
 * The check a publish passes before anything is written: the document it would make, read as
 * its author reviewed it (the draft's generation and revision, on the version `head`), changes
 * nothing its author may not read now (`checkCommitted`). It answers the draft's generation,
 * which the publish is then held to: the store publishes exactly the document checked here, or
 * refuses because the draft or the head moved in between. None when the author has no open
 * draft: the store then answers a retry with the version it made, or says the draft is closed.
 */
async function reviewedForPublish(
	rt: Runtime,
	request: Request,
	user: ReturnType<typeof userOf>,
	at: Publishing & { id: string },
): Promise<number | undefined> {
	const reviewed = await openPreview(rt, request, { ...editorOf(user), id: at.id });
	if (reviewed === undefined) return undefined;
	expectDraftGeneration(reviewed.generation, at.expectedGeneration);
	expectDraftRevision(reviewed.revision, at.expectedRevision);
	expectHead(reviewed.head, at.head);
	const from = await committedOver(rt, request, user, { ...at, head: reviewed.head });
	await checkCommitted(rt, user.viewer, { from, to: reviewed.doc });
	return reviewed.generation;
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
				const id = await rowId(rt, request, user, body.dashboardId);
				const generation =
					(await reviewedForPublish(rt, request, user, { ...body, id })) ?? body.expectedGeneration;
				const published = await storeFor(rt, request).publish({
					...editor,
					id,
					expectedRevision: body.expectedRevision,
					...(generation === undefined ? {} : { expectedGeneration: generation }),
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
