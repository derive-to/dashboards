import { createDashEndpoint } from "@derive-to/dashboards-core";
import { bodies, parseWith } from "../body";
import { listDashboards, loadDashboard } from "../dashboards";
import { hasOpenDraft, ownUnpublished, unpublishedFor } from "../editing";
import type { Runtime } from "../execute";
import { allows } from "../grant";
import { HttpError } from "../http";
import { dashboardResource } from "../owner";
import { userOf } from "../request";
import { shownDoc } from "../shown-doc";
import { viewDashboard } from "./access";

/** A dashboard as its viewer sees it, or the caller's own unpublished one from their draft. */
async function loadOrDraft(
	rt: Runtime,
	request: Request,
	user: ReturnType<typeof userOf>,
	id: string,
) {
	try {
		return await loadDashboard(rt, request, user, { id });
	} catch (error) {
		if (!(error instanceof HttpError) || error.code !== "NOT_FOUND") throw error;
		const draft = await unpublishedFor(rt, request, user, id);
		if (draft === null) throw error;
		return { id, version: 0, document: draft.doc, unpublished: true as const };
	}
}

/**
 * The dashboards a viewer may view, each checked with its owner; their own unpublished ones;
 * and whether they may make one.
 */
async function listFor(rt: Runtime, request: Request, user: ReturnType<typeof userOf>) {
	const { options } = rt;
	const { viewer } = user;
	const all = await listDashboards(rt, request, user);
	const allowed = await Promise.all(
		all.map(({ owner, ...d }) =>
			allows(options.access, viewer, "view", {
				kind: "dashboard",
				id: d.id,
				...(owner === undefined ? {} : { owner }),
			}),
		),
	);
	const own = await ownUnpublished(rt, request, user);
	const create =
		options.database !== undefined &&
		(await allows(options.access, viewer, "edit", { kind: "tenant" }));
	return {
		dashboards: [
			...all.filter((_d, i) => allowed[i] === true).map(({ owner: _o, ...d }) => d),
			...own,
		],
		can: { create },
	};
}

/** Listing and reading dashboards. */
export function readEndpoints(rt: Runtime) {
	const { options } = rt;
	return {
		listDashboards: createDashEndpoint("/dashboards/list", {
			method: "GET",
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.list, input),
			handler: ({ principal, request }) => listFor(rt, request, userOf(principal)),
		}),
		getDashboard: createDashEndpoint("/dashboards/get", {
			method: "POST",
			access: viewDashboard,
			parse: (input) => parseWith(bodies.dashboard, input),
			handler: async ({ body, principal, request }) => {
				const user = userOf(principal);
				const loaded = await loadOrDraft(rt, request, user, body.dashboardId);
				const resource = await dashboardResource(options, request, user, body.dashboardId);
				const [edit, manage] = await Promise.all([
					allows(options.access, user.viewer, "edit", resource),
					allows(options.access, user.viewer, "manage", resource),
				]);
				const canEdit = edit && options.database !== undefined;
				const waiting = canEdit && (await hasOpenDraft(rt, request, user, body.dashboardId));
				const shown = await shownDoc(rt, { request, viewer: user.viewer }, loaded.document);
				return {
					...loaded,
					...(shown === loaded.document ? {} : { shown }),
					can: { edit: canEdit, manage },
					...(waiting ? { hasDraft: true as const } : {}),
					tilesAfter: true as const,
				};
			},
		}),
	};
}
