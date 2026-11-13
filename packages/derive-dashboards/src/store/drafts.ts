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
import { loadDraft } from "./commands";
import {
	advanceDraft,
	dashboardRow,
	docDigest,
	draftAuthorId,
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

/**
 * The new dashboard a retried create already made, by the maker's request id; the same id
 * sent for a different dashboard is refused rather than answered with the first one.
 */
async function madeBefore(
	db: DashAdapter,
	a: { tenant: Tenant; author: Author; target: { create: Doc; requestId?: string } },
): Promise<Row | null> {
	const { requestId } = a.target;
	if (requestId === undefined) return null;
	const made = await db.findOne({
		table: "dd_dashboard",
		where: [
			{ field: "tenant_hash", value: await tenantHash(a.tenant) },
			{ field: "owner_kind", value: a.author.kind ?? "user" },
			{ field: "owner_id", value: a.author.id },
			{ field: "request_id", value: requestId },
			{ field: "archived_at", op: "isNull" },
		],
	});
	// A row made before digests were kept has none; its title is all there is to compare.
	const digest = made?.["request_digest"];
	const same =
		typeof digest === "string"
			? digest === (await docDigest(a.target.create))
			: made?.["title"] === a.target.create.meta.title;
	if (made !== null && !same)
		throw new HttpError(
			409,
			"REQUEST_REUSED",
			`The request id "${requestId}" already made "${String(made["title"])}". Send a new one for another dashboard.`,
		);
	return made;
}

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
	const made = await madeBefore(db, { ...a, target });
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
		if (existing?.["state"] === "open") return loadDraft(tx, existing);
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
			base_spec: doc,
			for_id: a.author.kind === "agent" ? (a.author.for ?? null) : null,
			updated_at: now(),
		};
		if (existing === null) {
			const data = {
				id: crypto.randomUUID(),
				dashboard_id: id,
				tenant_hash: await tenantHash(a.tenant),
				author_id: draftAuthorId(a.author),
				author_kind: a.author.kind ?? "user",
				generation: 1,
				...fresh,
			};
			await tx.create({ table: "dd_dashboard_draft", data });
			return draftOf(data, 0);
		}
		const generation = Number(existing["generation"]) + 1;
		await tx.updateMany({
			table: "dd_dashboard_draft",
			where: [{ field: "id", value: existing["id"] }],
			set: { ...fresh, generation },
		});
		return draftOf({ ...existing, ...fresh, generation }, 0);
	});
}

const bodyOf = ({ commandId: _id, ...body }: Command): CommandBody => body;
const digestOf = (command: Command) => sha256(canonical(bodyOf(command)));

/**
 * Commands this draft already applied, found in one read: by id, a retry with the same body is
 * acknowledged; the same id with another body is refused.
 */
async function newCommands(
	tx: DashAdapter,
	draftId: unknown,
	commands: readonly Command[],
): Promise<{ fresh: Command[]; acknowledged: CommandId[] }> {
	const seen = await tx.findMany({
		table: "dd_dashboard_draft_command",
		where: [
			{ field: "draft_id", value: draftId },
			{ field: "command_id", op: "in", value: commands.map((c) => c.commandId) },
		],
	});
	const digests = new Map(seen.map((r) => [String(r["command_id"]), String(r["digest"])]));
	const fresh: Command[] = [];
	const acknowledged: CommandId[] = [];
	for (const command of commands) {
		const stored = digests.get(command.commandId);
		// oxlint-disable-next-line no-await-in-loop -- a digest is a hash of this one command
		const same = stored !== undefined && stored === (await digestOf(command));
		if (stored === undefined) fresh.push(command);
		else if (same) acknowledged.push(command.commandId);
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
 * Applies a batch of commands to the author's open draft, made against `expectedRevision`: all or
 * nothing, a refused command refuses the batch with its reason. The commands are kept, in
 * order, so a publish on top of someone else's version can replay them.
 */
export function applyDraft(
	db: DashAdapter,
	a: {
		tenant: Tenant;
		id: string;
		author: Author;
		expectedRevision: number;
		commands: readonly Command[];
	},
): Promise<{ draft: Draft; acknowledged: readonly CommandId[] }> {
	return inTransaction(db, async (tx) => {
		const { row } = await openDraft(tx, a);
		const { fresh, acknowledged } = await newCommands(tx, row["id"], a.commands);
		const current = await loadDraft(tx, row);
		// A retry of a batch already applied is acknowledged whatever revision it names: the
		// client that lost the answer still holds the revision it sent the batch against.
		if (fresh.length === 0) return { draft: current, acknowledged };
		expectRevision(row, a.expectedRevision);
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
		const draft = draftOf({ ...row, spec: outcome.doc, revision }, current.steps + 1);
		return { draft, acknowledged };
	});
}
