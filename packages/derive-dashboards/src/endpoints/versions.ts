import { createDashEndpoint } from "@derive-to/dashboards-core";
import { bodies, parseWith } from "../body";
import { checkDocument, versionDoc } from "../checks";
import { parseDashboardId, servedAs } from "../dashboard-id";
import { editorOf, storedId, storeFor } from "../editing";
import type { Runtime } from "../execute";
import { allows } from "../grant";
import { HttpError } from "../http";
import { dashboardResource } from "../owner";
import { userOf } from "../request";
import { editDashboard, manageDashboard, viewDashboard } from "./access";

/**
 * Bringing an old version back as the next one: checked as an edit would be, every query in
 * it readable and a different lock only with `manage`.
 */
function restoreEndpoint(rt: Runtime) {
	return createDashEndpoint("/dashboards/restore", {
		method: "POST",
		access: editDashboard,
		parse: (input) => parseWith(bodies.restore, input),
		handler: async ({ body, principal, request }) => {
			const user = userOf(principal);
			const editor = editorOf(user);
			const id = await storedId(rt, request, user, body.dashboardId);
			if (id === null)
				throw new HttpError(
					404,
					"NOT_FOUND",
					"This dashboard has no published versions to restore.",
				);
			const store = storeFor(rt, request);
			const old = await store.getVersion({ tenant: editor.tenant, id, version: body.version });
			if (old === null)
				throw new HttpError(404, "NOT_FOUND", `There is no version ${body.version} to restore.`);
			const current = await store.get({ tenant: editor.tenant, ref: { id } });
			const resource = await dashboardResource(rt.options, request, user, body.dashboardId);
			await checkDocument(rt, user.viewer, resource, {
				restored: old.doc,
				current: current?.doc,
			});
			const published = await store.restore({
				...editor,
				id,
				version: body.version,
				requestId: body.requestId,
				expectedHead: current?.currentVersion ?? 0,
			});
			return servedAs(published, body.dashboardId);
		},
	});
}

/**
 * An earlier version's document, for a preview of it in place. It needs `edit`, as running its
 * tiles does: an old version can carry a looser lock than the current one.
 */
function versionEndpoint(rt: Runtime) {
	return createDashEndpoint("/dashboards/version", {
		method: "POST",
		access: editDashboard,
		parse: (input) => parseWith(bodies.version, input),
		handler: async ({ body, principal, request }) => {
			const user = userOf(principal);
			const old = await versionDoc(rt, request, user, body);
			return { version: old.version, document: old.doc };
		},
	});
}

/**
 * Deleting a dashboard for everyone, with `manage`: its row is archived, its versions kept. A
 * built-in, customized or not, is refused: its code document would come back in its place.
 */
function archiveEndpoint(rt: Runtime) {
	return createDashEndpoint("/dashboards/archive", {
		method: "POST",
		access: manageDashboard,
		parse: (input) => parseWith(bodies.archive, input),
		handler: async ({ body, principal, request }) => {
			const user = userOf(principal);
			if (!("id" in parseDashboardId(body.dashboardId)))
				throw new HttpError(400, "ARCHIVE_REFUSED", "A built-in dashboard cannot be deleted.");
			const id = await storedId(rt, request, user, body.dashboardId);
			if (id === null)
				throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${body.dashboardId}".`);
			await storeFor(rt, request).archive({ tenant: editorOf(user).tenant, id });
			return { archived: true as const };
		},
	});
}

/** A dashboard's history: its published versions, bringing an old one back, and deleting it. */
export function versionEndpoints(rt: Runtime) {
	return {
		versions: createDashEndpoint("/dashboards/versions", {
			method: "POST",
			access: viewDashboard,
			parse: (input) => parseWith(bodies.versions, input),
			handler: async ({ body, principal, request }) => {
				const user = userOf(principal);
				const id = await storedId(rt, request, user, body.dashboardId);
				// A built-in nobody has published over has no history yet.
				if (id === null) return { versions: [] };
				const { tenant } = editorOf(user);
				const page = 50;
				const versions = await storeFor(rt, request).versions({
					tenant,
					id,
					limit: page,
					...(body.before === undefined ? {} : { before: body.before }),
				});
				const last = versions.at(-1);
				const next = versions.length === page && last !== undefined ? { next: last.version } : {};
				// Who published is the host's people: shown to those who may edit, not to every viewer.
				const resource = await dashboardResource(rt.options, request, user, body.dashboardId);
				const editor = await allows(rt.options.access, user.viewer, "edit", resource);
				return {
					versions: editor ? versions : versions.map(({ author: _a, ...v }) => v),
					...next,
				};
			},
		}),
		version: versionEndpoint(rt),
		restore: restoreEndpoint(rt),
		archive: archiveEndpoint(rt),
	};
}
