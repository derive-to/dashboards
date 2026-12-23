import {
	commandsBetween,
	type DashAdapter,
	type Doc,
	type Mirror,
	type MirrorChange,
	type MirrorRef,
	type Row,
	reduceAll,
	type Tenant,
} from "@derive-to/dashboards-core";
import { HttpError } from "../http";
import { closeDashboard } from "./archive";
import { writeVersion } from "./commit";
import { dashboardRow, headDoc, insertDashboard, inTransaction } from "./rows";

/**
 * Taking in what was saved on the host's copy of a dashboard (`Mirror`), before anything here
 * reads or saves it. The order is always the same: the copy is locked first, then the library's
 * own rows, so two servers never wait on each other. The model of it is `/specs/Mirror.tla`.
 */

const TRIES = 5;

/**
 * Runs a statement of the host's own in the transaction a `mirror` function is given: its read
 * and write of the host's table then stand or fall with the library's.
 *
 *     lock: async (tx, { id }) => {
 *       await runOn(tx, "SELECT 1 FROM boards WHERE id = $1 FOR UPDATE", [id]);
 *     }
 */
export function runOn(
	tx: DashAdapter,
	text: string,
	params: readonly unknown[] = [],
): Promise<readonly Row[]> {
	if (tx.run === undefined)
		throw new Error(
			`The "${tx.id}" store cannot run the host's own statements: give its adapter a run, or use postgresStore.`,
		);
	return tx.run(text, params);
}

/** The document after one save of the copy; one that does not apply is the host's to fix, never dropped. */
function changed(doc: Doc | undefined, change: MirrorChange, id: string): Doc {
	if ("document" in change) return change.document;
	const outcome = doc === undefined ? undefined : reduceAll(doc, change.commands);
	if (outcome?.ok === true) return outcome.doc;
	const why = outcome?.issue.message ?? "There is no document yet to edit: give the whole one.";
	throw new HttpError(500, "MIRROR_REFUSED", `A save of "${id}" could not be taken in. ${why}`);
}

/** What a save of the copy changed, as edits, as any version keeps them; none where no edit makes it. */
function editsOf(doc: Doc | undefined, change: MirrorChange) {
	if ("commands" in change) return { edits: [{ commands: change.commands }] };
	const commands = doc === undefined ? [] : commandsBetween(doc, change.document);
	const kept = doc !== undefined && commands.length > 0 && reduceAll(doc, commands).ok;
	return kept ? { edits: [{ commands }] } : {};
}

/** Who a dashboard is, where no save says who made it: its owner. */
const ownerOf = (row: Row | null) => (typeof row?.owner_id === "string" ? row.owner_id : "");

/** Every save of the copy as a version of its own, each by who made it. */
async function takeIn(
	tx: DashAdapter,
	ref: MirrorRef,
	at: { row: Row | null; changes: readonly MirrorChange[]; head: { version: number; doc?: Doc } },
) {
	let { version, doc } = at.head;
	let row = at.row;
	for (const change of at.changes) {
		const next = changed(doc, change, ref.id);
		const edits = editsOf(doc, change);
		// oxlint-disable-next-line no-await-in-loop -- each version is on top of the one before
		row ??= await insertDashboard(tx, { ...ref, author: change.author, doc: next });
		// oxlint-disable-next-line no-await-in-loop -- in order
		version = await writeVersion(tx, {
			...ref,
			author: change.author,
			requestId: crypto.randomUUID(),
			head: version,
			doc: next,
			basedOn: version,
			...(change.message === undefined ? {} : { message: change.message }),
			...(change.at === undefined ? {} : { at: change.at }),
			...edits,
		});
		doc = next;
	}
	return { version, doc };
}

/** The library's own copy of a dashboard as it is, and as the host is told of it. */
async function held(tx: DashAdapter, ref: MirrorRef) {
	const row = await dashboardRow(tx, ref.tenant, { id: ref.id });
	const head: Awaited<ReturnType<typeof headDoc>> =
		row === null ? { version: 0 } : await headDoc(tx, row);
	const current =
		head.doc === undefined ? undefined : { version: head.version, document: head.doc };
	return { row, head, current };
}

/** Takes in the copy's saves, in a transaction of their own: they stay whatever comes after. */
async function catchUp(db: DashAdapter, mirror: Mirror, ref: MirrorRef): Promise<void> {
	await inTransaction(db, async (tx) => {
		await mirror.lock(tx, ref);
		// Another server may have taken them in while this one waited for the lock.
		if (!(await mirror.moved(tx, ref))) return;
		const { row, head, current } = await held(tx, ref);
		const changes = await mirror.changes(tx, ref, current);
		if (changes === "deleted") {
			if (row !== null) await closeDashboard(tx, row);
			return;
		}
		const { version, doc } = await takeIn(tx, ref, { row, changes, head });
		if (doc === undefined) return;
		const author = changes.at(-1)?.author ?? { id: ownerOf(row) };
		await mirror.saved(tx, { ...ref, version, document: doc, author, from: "mirror" });
	});
}

/** Brings the library in step with the host's copy, if it was saved since; one lookup when it was not. */
export async function inStep(
	db: DashAdapter,
	mirror: Mirror | undefined,
	ref: MirrorRef,
): Promise<boolean> {
	if (mirror === undefined || !(await mirror.moved(db, ref))) return false;
	await catchUp(db, mirror, ref);
	return true;
}

/** Takes in every dashboard of a tenant saved on the host's copy, so a list has them all as they are. */
export async function allInStep(
	db: DashAdapter,
	mirror: Mirror | undefined,
	tenant: Tenant,
): Promise<void> {
	if (mirror === undefined) return;
	for (const id of await mirror.waiting(db, tenant)) {
		// oxlint-disable-next-line no-await-in-loop -- one transaction at a time: a list is no reason to hold many
		await inStep(db, mirror, { tenant, id });
	}
}

/**
 * Runs a save as one transaction, on a dashboard in step with the host's copy and locked with it:
 * a save made on the copy at the same moment is taken in first, and the write decides again.
 */
export async function savingWith<T>(
	db: DashAdapter,
	{ mirror, ref }: { mirror: Mirror | undefined; ref: MirrorRef },
	work: (tx: DashAdapter) => Promise<T>,
): Promise<T> {
	if (mirror === undefined) return inTransaction(db, work);
	for (let tried = 0; tried < TRIES; tried += 1) {
		// oxlint-disable-next-line no-await-in-loop -- each try waits for the one before
		await inStep(db, mirror, ref);
		// oxlint-disable-next-line no-await-in-loop -- as above
		const done = await inTransaction(db, async (tx) => {
			await mirror.lock(tx, ref);
			return (await mirror.moved(tx, ref)) ? undefined : { value: await work(tx) };
		});
		if (done !== undefined) return done.value;
	}
	throw new HttpError(503, "RETRYABLE", "Others were saving at the same moment. Try again.");
}
