import { createDashEndpoint } from "@derive-dashboards/core";
import { bodies, parseWith } from "../body";
import { checkDocument } from "../checks";
import { editorOf, refuseAgent, rowId, storedId, storeFor } from "../editing";
import type { Runtime } from "../execute";
import { HttpError } from "../http";
import { dashboardResource } from "../owner";
import { userOf } from "../request";
import { editDashboard } from "./access";

const agentAuthor = (id: string) => ({ id, kind: "agent" as const });

/** The proposals waiting for the caller, on dashboards they may still edit. */
function listEndpoint(rt: Runtime) {
	return {
		proposals: createDashEndpoint("/dashboards/proposals", {
			method: "POST",
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.proposals, input),
			handler: async ({ body, principal, request }) => {
				const user = userOf(principal);
				if (user.viewer.agent !== undefined || rt.options.database === undefined)
					return { proposals: [] };
				const id =
					body.dashboardId === undefined
						? undefined
						: await storedId(rt, request, user, body.dashboardId);
				if (id === null) return { proposals: [] };
				const { tenant } = editorOf(user);
				const all = await storeFor(rt, request).proposals({
					tenant,
					for: user.viewer.id,
					...(id === undefined ? {} : { id }),
				});
				// Only proposals on dashboards the person may still edit.
				const can = await Promise.all(
					all.map(async (p) =>
						rt.options.access.can(
							user.viewer,
							"edit",
							await dashboardResource(rt.options, request, user, p.dashboardId),
						),
					),
				);
				return { proposals: all.filter((_p, i) => can[i] === true) };
			},
		}),
	};
}

/** Adopting a proposal as the person's own draft, or declining it. */
function decideEndpoints(rt: Runtime) {
	return {
		adoptProposal: createDashEndpoint("/dashboards/proposals/adopt", {
			method: "POST",
			access: editDashboard,
			parse: (input) => parseWith(bodies.adopt, input),
			handler: async ({ body, principal, request }) => {
				const user = userOf(principal);
				refuseAgent(user, "adopt a proposal");
				const editor = editorOf(user);
				const id = await rowId(rt, request, user, body.dashboardId);
				const store = storeFor(rt, request);
				// The agent's draft for this person only: nobody can check another's proposal.
				const agent = { ...agentAuthor(body.agentId), for: user.viewer.id };
				const proposal = await store.getDraft({ tenant: editor.tenant, id, author: agent });
				if (proposal === null)
					throw new HttpError(404, "NOT_FOUND", "There is no open proposal from that agent.");
				if (proposal.revision !== body.revision)
					throw new HttpError(
						409,
						"DRAFT_CONFLICT",
						"The agent changed its proposal since you reviewed it. Review it again.",
					);
				const current = await store.get({ tenant: editor.tenant, idOrKey: id });
				const resource = await dashboardResource(rt.options, request, user, body.dashboardId);
				await checkDocument(rt, user.viewer, resource, {
					restored: proposal.doc,
					current: current?.doc,
				});
				return store.adopt({ ...editor, id, agent, expectedRevision: body.revision });
			},
		}),
		declineProposal: createDashEndpoint("/dashboards/proposals/decline", {
			method: "POST",
			access: editDashboard,
			parse: (input) => parseWith(bodies.proposal, input),
			handler: async ({ body, principal, request }) => {
				const user = userOf(principal);
				refuseAgent(user, "decline a proposal");
				await storeFor(rt, request).decline({
					...editorOf(user),
					id: await rowId(rt, request, user, body.dashboardId),
					agent: { ...agentAuthor(body.agentId), for: user.viewer.id },
				});
				return { declined: true as const };
			},
		}),
	};
}

/**
 * An agent's drafts, as the person it acts for sees them: listed, adopted as their own draft
 * (to review, change or publish), or declined. Only that person sees them, and adopting one
 * checks every query and the lock against that person, as if they had made the edits.
 */
export function proposalEndpoints(rt: Runtime) {
	return { ...listEndpoint(rt), ...decideEndpoints(rt) };
}
