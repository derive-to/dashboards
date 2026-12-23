import type {
	Author,
	CommandBody,
	DashAdapter,
	Doc,
	Mirror,
	MirroredVersion,
	Tenant,
} from "@derive-to/dashboards-core";
import { HttpError } from "../http";
import type { Kept } from "./commands";
import { now } from "./rows";
import { tenantHash } from "./tenant";

/**
 * The one way a version is made: a publish, a restore, a document saved whole and a save taken in
 * from a mirror all end here, in the transaction they decided in. The version, the dashboard's
 * head and the host's copy are written together or not at all.
 */

/** A version's steps as it keeps them: which commands were made as one, and by whom. */
type StoredStep = { commands: readonly CommandBody[]; by?: string };

/** The kept commands of a draft, step by step, oldest first. */
export function stepsOf(kept: readonly Kept[]): StoredStep[] {
	const steps = new Map<number, Kept[]>();
	for (const k of kept) {
		const step = steps.get(k.revision);
		if (step === undefined) steps.set(k.revision, [k]);
		else step.push(k);
	}
	return [...steps.entries()]
		.toSorted(([a], [b]) => a - b)
		.map(([, commands]) => {
			const by = commands[0]?.by;
			return { commands: commands.map((k) => k.body), ...(by === undefined ? {} : { by }) };
		});
}

export type Commit = {
	tenant: Tenant;
	id: string;
	author: Author;
	requestId: string;
	/** The version it is made on top of, 0 for the first; still current, or nothing is written. */
	head: number;
	doc: Doc;
	basedOn: number;
	restoredFrom?: number;
	message?: string;
	edits?: readonly StoredStep[];
	/** When it was saved, where that was before now: a save taken in from a host's copy. */
	at?: string;
};

async function insertVersion(tx: DashAdapter, a: Commit) {
	await tx.create({
		table: "dd_dashboard_version",
		data: {
			id: crypto.randomUUID(),
			dashboard_id: a.id,
			tenant_hash: await tenantHash(a.tenant),
			n: a.head + 1,
			spec: a.doc,
			spec_version: a.doc.specVersion,
			author_id: a.author.id,
			author_kind: a.author.kind ?? "user",
			request_id: a.requestId,
			based_on: a.basedOn === 0 ? null : a.basedOn,
			restored_from: a.restoredFrom ?? null,
			message: a.message ?? null,
			edits: a.edits ?? null,
			created_at: a.at ?? now(),
		},
	});
}

/**
 * Makes `head + 1` the dashboard's current version, only if `head` still is: the unique version
 * number already stops two publishes, and this keeps the head from ever moving backwards.
 */
async function advanceHead(tx: DashAdapter, { id, head, doc }: Commit) {
	const moved = await tx.updateMany({
		table: "dd_dashboard",
		where: [
			{ field: "id", value: id },
			head === 0
				? { field: "current_version", op: "isNull" }
				: { field: "current_version", value: head },
		],
		set: {
			current_version: head + 1,
			title: doc.meta.title,
			description: doc.meta.description ?? null,
			updated_at: now(),
		},
	});
	if (moved !== 1)
		throw new HttpError(503, "RETRYABLE", "Someone published at the same moment. Try again.");
}

/** Writes a version and moves the head to it; a mirror is not told (`commit`, `takeIn` do). */
export async function writeVersion(tx: DashAdapter, a: Commit): Promise<number> {
	await insertVersion(tx, a);
	await advanceHead(tx, a);
	return a.head + 1;
}

/** Makes the next version, and writes it to the host's copy in the same transaction. */
export async function commit(
	tx: DashAdapter,
	a: Commit,
	mirror: Mirror | undefined,
): Promise<number> {
	const version = await writeVersion(tx, a);
	const saved: MirroredVersion = {
		tenant: a.tenant,
		id: a.id,
		version,
		document: a.doc,
		author: a.author,
		from: "library",
	};
	await mirror?.saved(tx, saved);
	return version;
}
