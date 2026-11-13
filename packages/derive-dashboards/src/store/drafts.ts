import {
	type Author,
	type Command,
	type CommandBody,
	type CommandId,
	canonical,
	type DashAdapter,
	type Doc,
	type Draft,
	type DraftTarget,
	type Row,
	reduceAll,
	type Tenant,
} from "@derive-dashboards/core";
import { sha256 } from "../cache";
import { HttpError } from "../http";
import {
	advanceDraft,
	dashboardRow,
	draftOf,
	draftRow,
	expectRevision,
	headDoc,
	insertDashboard,
	inTransaction,
	now,
	openDraft,
} from "./rows";
import { tenantHash } from "./tenant";

/** The dashboard row a draft edits, made for a built-in or a new dashboard the first time. */
async function targetRow(
	db: DashAdapter,
	a: { tenant: Tenant; author: Author; target: DraftTarget },
): Promise<{ row: Row; base: Doc | undefined }> {
	const { target } = a;
	if ("id" in target) {
		const row = await dashboardRow(db, a.tenant, { id: target.id });
		if (row === null)
			throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${target.id}".`);
		return { row, base: undefined };
	}
	if ("builtIn" in target) {
		const found = await dashboardRow(db, a.tenant, { key: target.builtIn });
		const row =
			found ?? (await insertDashboard(db, { ...a, doc: target.doc, key: target.builtIn }));
		return { row, base: target.doc };
	}
	const made =
		target.requestId === undefined
			? null
			: await db.findOne({
					table: "dd_dashboard",
					where: [
						{ field: "tenant_hash", value: await tenantHash(a.tenant) },
						{ field: "owner_kind", value: a.author.kind ?? "user" },
						{ field: "owner_id", value: a.author.id },
						{ field: "request_id", value: target.requestId },
						{ field: "archived_at", op: "isNull" },
					],
				});
	const row =
		made ??
		(await insertDashboard(db, {
			...a,
			doc: target.create,
			...(target.requestId === undefined ? {} : { requestId: target.requestId }),
		}));
	return { row, base: target.create };
}

/**
 * The author's open draft of the target, or a new one from its current document: the latest
 * published version, else the built-in's code document or the new dashboard's first one.
 */
export function startDraft(
	db: DashAdapter,
	a: { tenant: Tenant; author: Author; target: DraftTarget },
): Promise<Draft> {
	return inTransaction(db, async (tx) => {
		const { row, base } = await targetRow(tx, a);
		const id = String(row["id"]);
		const existing = await draftRow(tx, id, a.author);
		if (existing?.["state"] === "open") return draftOf(existing);
		const head = await headDoc(tx, row);
		const doc = head.doc ?? base;
		if (doc === undefined)
			throw new HttpError(404, "NOT_FOUND", `The dashboard "${id}" has no document to edit.`);
		const fresh = {
			state: "open",
			closed_by: null,
			revision: 0,
			base_version: head.version,
			spec: doc,
			updated_at: now(),
		};
		if (existing === null) {
			const data = {
				id: crypto.randomUUID(),
				dashboard_id: id,
				tenant_hash: await tenantHash(a.tenant),
				author_id: a.author.id,
				author_kind: a.author.kind ?? "user",
				generation: 1,
				...fresh,
			};
			await tx.create({ table: "dd_dashboard_draft", data });
			return draftOf(data);
		}
		const generation = Number(existing["generation"]) + 1;
		await tx.updateMany({
			table: "dd_dashboard_draft",
			where: [{ field: "id", value: existing["id"] }],
			set: { ...fresh, generation },
		});
		return draftOf({ ...existing, ...fresh, generation });
	});
}

const bodyOf = ({ commandId: _id, ...body }: Command): CommandBody => body;
const digestOf = (command: Command) => sha256(canonical(bodyOf(command)));

/** Commands this draft already applied: by id, a retry with the same body is acknowledged; a different one is refused. */
async function newCommands(
	tx: DashAdapter,
	draftId: unknown,
	commands: readonly Command[],
): Promise<{ fresh: Command[]; acknowledged: CommandId[] }> {
	const fresh: Command[] = [];
	const acknowledged: CommandId[] = [];
	for (const command of commands) {
		// oxlint-disable-next-line no-await-in-loop -- one transaction, one statement at a time
		const seen = await tx.findOne({
			table: "dd_dashboard_draft_command",
			where: [
				{ field: "draft_id", value: draftId },
				{ field: "command_id", value: command.commandId },
			],
		});
		// oxlint-disable-next-line no-await-in-loop -- the digest is part of the same check
		const digest = await digestOf(command);
		if (seen === null) fresh.push(command);
		else if (seen["digest"] === digest) acknowledged.push(command.commandId);
		else
			throw new HttpError(
				409,
				"DUPLICATE_COMMAND_ID",
				`The command id "${command.commandId}" was used for another edit.`,
			);
	}
	return { fresh, acknowledged };
}

/**
 * Applies a batch of commands to the author's open draft, made against `baseRevision`: all or
 * nothing, a refused command refuses the batch with its reason. The commands are kept, in
 * order, so a publish on top of someone else's version can replay them.
 */
export function applyDraft(
	db: DashAdapter,
	a: {
		tenant: Tenant;
		id: string;
		author: Author;
		baseRevision: number;
		commands: readonly Command[];
	},
): Promise<{ draft: Draft; acknowledged: readonly CommandId[] }> {
	return inTransaction(db, async (tx) => {
		const { row } = await openDraft(tx, a);
		expectRevision(row, a.baseRevision);
		const { fresh, acknowledged } = await newCommands(tx, row["id"], a.commands);
		const current = draftOf(row);
		if (fresh.length === 0) return { draft: current, acknowledged };
		const outcome = reduceAll(
			current.doc,
			fresh.map((c) => bodyOf(c)),
		);
		if (!outcome.ok)
			throw new HttpError(400, "EDIT_REFUSED", outcome.issue.message, [outcome.issue]);
		const revision = current.revision + 1;
		const at = now();
		await advanceDraft(tx, row, { spec: outcome.doc, revision, updated_at: at });
		const digests = await Promise.all(fresh.map((c) => digestOf(c)));
		const first = await tx.count({
			table: "dd_dashboard_draft_command",
			where: [{ field: "draft_id", value: row["id"] }],
		});
		for (const [i, command] of fresh.entries()) {
			// oxlint-disable-next-line no-await-in-loop -- one transaction, one statement at a time
			await tx.create({
				table: "dd_dashboard_draft_command",
				data: {
					draft_id: row["id"],
					command_id: command.commandId,
					digest: digests[i],
					body: bodyOf(command),
					revision,
					seq: first + i,
					created_at: at,
				},
			});
		}
		return { draft: { ...current, doc: outcome.doc, revision }, acknowledged };
	});
}

/**
 * Drops the author's open draft. A dashboard that was never published, and that nobody else
 * is editing, goes with it: a new one disappears, and a built-in serves its code document.
 */
export function discardDraft(
	db: DashAdapter,
	a: { tenant: Tenant; id: string; author: Author; expectedRevision: number },
): Promise<{ removed: boolean }> {
	return inTransaction(db, async (tx) => {
		const { row, dashboard } = await openDraft(tx, a);
		expectRevision(row, a.expectedRevision);
		await tx.deleteMany({
			table: "dd_dashboard_draft_command",
			where: [{ field: "draft_id", value: row["id"] }],
		});
		const others = await tx.count({
			table: "dd_dashboard_draft",
			where: [
				{ field: "dashboard_id", value: dashboard["id"] },
				{ field: "state", value: "open" },
				{ field: "id", op: "ne", value: row["id"] },
			],
		});
		if (dashboard["current_version"] === null && others === 0) {
			await tx.deleteMany({
				table: "dd_dashboard_draft",
				where: [{ field: "dashboard_id", value: dashboard["id"] }],
			});
			await tx.deleteMany({
				table: "dd_dashboard",
				where: [{ field: "id", value: dashboard["id"] }],
			});
			// A built-in still serves its code document: only a new dashboard is gone.
			return { removed: dashboard["default_of"] === null };
		}
		await advanceDraft(tx, row, { state: "closed", updated_at: now() });
		return { removed: false };
	});
}
