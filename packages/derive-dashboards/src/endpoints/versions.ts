import { createDashEndpoint } from "@derive-dashboards/core";
import { bodies, parseWith } from "../body";
import { editorOf, rowId, storedId, storeFor } from "../editing";
import type { Runtime } from "../execute";
import { userOf } from "../request";
import { editDashboard, viewDashboard } from "./access";

/** A dashboard's history: its published versions, and bringing an old one back. */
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
				return { versions: await storeFor(rt, request).versions({ tenant, id }) };
			},
		}),
		restore: createDashEndpoint("/dashboards/restore", {
			method: "POST",
			access: editDashboard,
			parse: (input) => parseWith(bodies.restore, input),
			handler: async ({ body, principal, request }) => {
				const user = userOf(principal);
				const editor = editorOf(user);
				const published = await storeFor(rt, request).restore({
					...editor,
					id: await rowId(rt, request, user, body.dashboardId),
					version: body.version,
					requestId: body.requestId,
				});
				await rt.cache?.invalidate(editor.tenant);
				return published;
			},
		}),
	};
}
