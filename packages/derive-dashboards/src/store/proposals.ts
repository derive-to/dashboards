import type { Author, DashAdapter, Draft, Proposal, Row, Tenant } from "@derive-dashboards/core";
import { HttpError } from "../http";
import { keptCommands, loadDraft, rewriteCommands } from "./commands";
import {
	advanceDraft,
	agentOfDraft,
	dashboardRow,
	draftOf,
	draftRow,
	expectRevision,
	inTransaction,
	now,
} from "./rows";
import { tenantHash } from "./tenant";

/** An agent's drafts are proposals to the person it acts for: listed, adopted or declined by them. */

/** The open drafts agents made for a person, with changes, newest first. */
export async function proposals(
	db: DashAdapter,
	a: { tenant: Tenant; for: string; id?: string },
): Promise<Proposal[]> {
	const rows = await db.findMany({
		table: "dd_dashboard_draft",
		where: [
			{ field: "tenant_hash", value: await tenantHash(a.tenant) },
			{ field: "author_kind", value: "agent" },
			{ field: "for_id", value: a.for },
			{ field: "state", value: "open" },
			...(a.id === undefined ? [] : [{ field: "dashboard_id", value: a.id }]),
		],
		orderBy: [{ field: "updated_at", direction: "desc" }],
		limit: 100,
	});
	const dashboards = await Promise.all(
		rows.map((r) => dashboardRow(db, a.tenant, { id: String(r["dashboard_id"]) })),
	);
	return rows.flatMap((row, i) => {
		const draft = draftOf(row, 0);
		if (dashboards[i] === null || draft.changes.length === 0) return [];
		return [
			{
				dashboardId: draft.dashboardId,
				title: draft.doc.meta.title,
				agent: agentOfDraft(row),
				baseVersion: draft.baseVersion,
				revision: draft.revision,
				changes: draft.changes,
				updatedAt: String(row["updated_at"]),
			},
		];
	});
}

/** The agent's open draft for this person, or a refusal that says there is none. */
async function proposalRow(
	tx: DashAdapter,
	a: { tenant: Tenant; id: string; agent: Author; for: string },
) {
	const dashboard = await dashboardRow(tx, a.tenant, { id: a.id });
	const agent: Author = { id: a.agent.id, kind: "agent", for: a.for };
	const row = dashboard === null ? null : await draftRow(tx, a.id, agent);
	if (row?.["state"] !== "open" || row["for_id"] !== a.for)
		throw new HttpError(404, "NOT_FOUND", "There is no open proposal from that agent for you.");
	return row;
}

/** Closes an agent's draft and forgets its commands. */
async function close(tx: DashAdapter, row: Row) {
	await tx.deleteMany({
		table: "dd_dashboard_draft_command",
		where: [{ field: "draft_id", value: row["id"] }],
	});
	await advanceDraft(tx, row, { state: "closed", updated_at: now() });
}

/** The person's draft row, made fresh from the proposal: same start, same document, same commands. */
async function takeOver(
	tx: DashAdapter,
	agentRow: Row,
	a: { tenant: Tenant; author: Author; id: string },
): Promise<Row> {
	const mine = await draftRow(tx, a.id, a.author);
	if (mine?.["state"] === "open" && Number(mine["revision"]) > 0)
		throw new HttpError(
			409,
			"DRAFT_CONFLICT",
			"You have your own changes open on this dashboard. Publish or discard them first.",
		);
	const agent = agentOfDraft(agentRow);
	// The person's draft goes on from the agent's revision, so their own next edit is a step
	// of its own and Undo takes it back first.
	const fresh = {
		state: "open",
		closed_by: null,
		revision: Number(agentRow["revision"]),
		base_version: agentRow["base_version"],
		spec: agentRow["spec"],
		base_spec: agentRow["base_spec"],
		for_id: null,
		proposed_by_id: agent.id,
		proposed_by_kind: "agent",
		updated_at: now(),
	};
	if (mine === null) {
		const data = {
			id: crypto.randomUUID(),
			dashboard_id: a.id,
			tenant_hash: await tenantHash(a.tenant),
			author_id: a.author.id,
			author_kind: a.author.kind ?? "user",
			generation: 1,
			...fresh,
		};
		await tx.create({ table: "dd_dashboard_draft", data });
		return data;
	}
	const set = { ...fresh, generation: Number(mine["generation"]) + 1 };
	await tx.updateMany({
		table: "dd_dashboard_draft",
		where: [{ field: "id", value: mine["id"] }],
		set,
	});
	return { ...mine, ...set };
}

/**
 * Makes an agent's proposal the person's own draft: it starts where the agent's did, with the
 * agent's edits, which the person can review, change, undo or publish. The draft names the
 * agent, so the version it publishes names both. The proposal closes.
 */
export function adopt(
	db: DashAdapter,
	a: { tenant: Tenant; id: string; author: Author; agent: Author; expectedRevision: number },
): Promise<Draft> {
	return inTransaction(db, async (tx) => {
		const agentRow = await proposalRow(tx, { ...a, for: a.author.id });
		// Adopt exactly the proposal that was checked against the person, never a later one.
		expectRevision(agentRow, a.expectedRevision);
		const row = await takeOver(tx, agentRow, a);
		await rewriteCommands(tx, row["id"], await keptCommands(tx, agentRow["id"]));
		await close(tx, agentRow);
		return loadDraft(tx, row);
	});
}

/** Closes an agent's proposal to this person without publishing it. */
export function decline(
	db: DashAdapter,
	a: { tenant: Tenant; id: string; author: Author; agent: Author },
): Promise<void> {
	return inTransaction(db, async (tx) => {
		await close(tx, await proposalRow(tx, { ...a, for: a.author.id }));
	});
}
