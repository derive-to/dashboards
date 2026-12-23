import type {
	Author,
	CommandBody,
	DashAdapter,
	Doc,
	Mirror,
	MirroredVersion,
	Row,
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

const versionRow = async (a: Commit): Promise<Row> => ({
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
});

/** How many versions one statement writes: each holds a whole document. */
const AT_ONCE = 20;

async function insertVersions(tx: DashAdapter, made: readonly Commit[]) {
	const table = "dd_dashboard_version";
	const rows = await Promise.all(made.map((a) => versionRow(a)));
	for (let from = 0; from < rows.length; from += AT_ONCE) {
		const some = rows.slice(from, from + AT_ONCE);
		// oxlint-disable-next-line no-await-in-loop -- a store without createMany, one row at a time
		if (tx.createMany === undefined) for (const data of some) await tx.create({ table, data });
		// oxlint-disable-next-line no-await-in-loop -- one transaction: one statement at a time
		else await tx.createMany({ table, rows: some });
	}
}

/**
 * Makes the version `to` makes the dashboard's current one, only if `head` still is: the unique version
 * number already stops two publishes, and this keeps the head from ever moving backwards.
 */
async function advanceHead(tx: DashAdapter, a: { id: string; head: number; to: Commit }) {
	const { meta } = a.to.doc;
	const moved = await tx.updateMany({
		table: "dd_dashboard",
		where: [
			{ field: "id", value: a.id },
			a.head === 0
				? { field: "current_version", op: "isNull" }
				: { field: "current_version", value: a.head },
		],
		set: {
			current_version: a.to.head + 1,
			title: meta.title,
			description: meta.description ?? null,
			updated_at: now(),
		},
	});
	if (moved !== 1)
		throw new HttpError(503, "RETRYABLE", "Someone published at the same moment. Try again.");
}

/**
 * Writes versions, each on top of the one before, and moves the head to the last; a mirror is
 * not told (`commit`, `takeIn` do).
 */
export async function writeVersions(tx: DashAdapter, made: readonly Commit[]): Promise<void> {
	const [first] = made;
	const last = made.at(-1);
	if (first === undefined || last === undefined) return;
	await insertVersions(tx, made);
	await advanceHead(tx, { id: first.id, head: first.head, to: last });
}

/** Makes the next version, and writes it to the host's copy in the same transaction. */
export async function commit(
	tx: DashAdapter,
	a: Commit,
	mirror: Mirror | undefined,
): Promise<number> {
	await writeVersions(tx, [a]);
	const version = a.head + 1;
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
