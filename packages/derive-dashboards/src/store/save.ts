import {
	type Author,
	commandsBetween,
	type DashAdapter,
	type Doc,
	documentKindIssues,
	editedKindIssues,
	isRecord,
	type Kinds,
	normalDoc,
	type Published,
	type Row,
	reduceAll,
	type Tenant,
} from "@derive-to/dashboards-core";
import { loadDocument } from "@derive-to/dashboards-core/schema";
import { HttpError } from "../http";
import { commit } from "./commit";
import { savingWith } from "./mirror";
import { earlier } from "./publish";
import { dashboardRow, docDigest, documentOf, headDoc, insertDashboard } from "./rows";
import { KIT, type StoreRules } from "./rules";

/** A document given whole, checked as a stored one is; what is wrong is named, each at its path. */
function checkedDocument(input: unknown): Doc {
	const loaded = loadDocument(input);
	if (loaded.ok) return loaded.doc;
	const [first] = loaded.issues;
	const where = first === undefined ? "" : `${first.path.join(".")}: ${first.message}`;
	throw new HttpError(400, "DOCUMENT_INVALID", where, { issues: loaded.issues });
}

/** A save that changed nothing made no version, so the dashboard's row keeps that it was answered. */
type Quiet = { request: string; kind: string; author: string; version: number; digest: string };

/** How many are kept: a retry comes soon after, and a host may save an unchanged document often. */
const QUIET_KEPT = 50;

const quietSaves = (row: Row | null): Quiet[] =>
	Array.isArray(row?.quiet_saves)
		? row.quiet_saves.filter((q): q is Quiet => isRecord(q) && typeof q.request === "string")
		: [];

type Asked = { id: string; author: Author; requestId: string; digest: string };

const quietOf = ({ author, requestId, digest }: Asked, version: number): Quiet => ({
	request: requestId,
	kind: author.kind ?? "user",
	author: author.id,
	version,
	digest,
});

async function keepQuiet(tx: DashAdapter, row: Row, quiet: Quiet): Promise<void> {
	await tx.updateMany({
		table: "dd_dashboard",
		where: [{ field: "id", value: row.id }],
		set: { quiet_saves: [...quietSaves(row), quiet].slice(-QUIET_KEPT) },
	});
}

/** What a save already did, by its author's request id: the version it made, or found unchanged. */
async function doneBefore(
	tx: DashAdapter,
	row: Row | null,
	a: Asked,
): Promise<{ version: number; digest: string } | null> {
	if (row === null) return null;
	const { request, kind, author } = quietOf(a, 0);
	const quiet = quietSaves(row).find(
		(q) => q.request === request && q.kind === kind && q.author === author,
	);
	if (quiet !== undefined) return quiet;
	const made = await earlier(tx, a.id, a.requestId, a.author);
	if (made === null) return null;
	const digest = await docDigest(normalDoc(documentOf(made.spec, `dashboard "${a.id}"`)));
	return { version: Number(made.n), digest };
}

/** The version a retry of the same save is answered with; the same id with another document is refused. */
async function madeBefore(tx: DashAdapter, row: Row | null, a: Asked): Promise<number | undefined> {
	const done = await doneBefore(tx, row, a);
	if (done !== null && done.digest !== a.digest)
		throw new HttpError(
			409,
			"REQUEST_REUSED",
			`The request id "${a.requestId}" already saved version ${String(done.version)}. Send a new one for another document.`,
		);
	return done?.version;
}

/** Refuses an id some other dashboard has: another tenant's, or one that was deleted. */
async function refuseTaken(tx: DashAdapter, id: string) {
	const taken = await tx.findOne({ table: "dd_dashboard", where: [{ field: "id", value: id }] });
	if (taken !== null)
		throw new HttpError(409, "DASHBOARD_ID_TAKEN", `The dashboard id "${id}" is already used.`);
}

/**
 * What a save changes, as edits, and the document they make. A document no edit could make (a tab
 * renamed to nothing) is refused, so every version is the one before it with its edits.
 */
function editsOf(before: Doc | undefined, given: Doc) {
	if (before === undefined) return { edits: [], doc: normalDoc(given) };
	const edits = commandsBetween(before, given);
	const outcome = reduceAll(before, edits);
	if (!outcome.ok)
		throw new HttpError(400, "EDIT_REFUSED", outcome.issue.message, { issues: [outcome.issue] });
	return { edits, doc: outcome.doc };
}

/** Refuses what a widget's own kind does not take: of a new dashboard all of it, else what changed. */
function refuseWrong(before: Doc | undefined, doc: Doc, kinds: Kinds): void {
	const wrong =
		before === undefined ? documentKindIssues(doc, kinds) : editedKindIssues(before, doc, kinds);
	if (wrong[0] !== undefined)
		throw new HttpError(400, "EDIT_REFUSED", wrong[0].message, { issues: wrong });
}

/**
 * Saves a whole document as the dashboard's next version, or makes the dashboard. What it changes
 * is worked out as edits (`commandsBetween`) and kept with the version, so history, review and
 * open drafts read it as they read any publish.
 */
export async function saveDocument(
	db: DashAdapter,
	a: {
		tenant: Tenant;
		id: string;
		author: Author;
		document: unknown;
		requestId: string;
		expectedHead?: number;
	},
	{ kinds = KIT, mirror }: StoreRules = {},
): Promise<Published> {
	const given = checkedDocument(a.document);
	const digest = await docDigest(normalDoc(given));
	const saved = await savingWith(db, { mirror, ref: a }, async (tx) => {
		const row = await dashboardRow(tx, a.tenant, { id: a.id });
		const head = row === null ? { version: 0, doc: undefined } : await headDoc(tx, row);
		const asked = { ...a, digest };
		const before = await madeBefore(tx, row, asked);
		if (before !== undefined) return { dashboardId: a.id, version: before };
		if (a.expectedHead !== undefined && a.expectedHead !== head.version)
			throw new HttpError(409, "VERSION_CONFLICT", "The dashboard changed. Load it again.");
		const { edits, doc } = editsOf(head.doc, given);
		if (row !== null && head.doc !== undefined && edits.length === 0) {
			await keepQuiet(tx, row, quietOf(asked, head.version));
			return { dashboardId: a.id, version: head.version };
		}
		refuseWrong(head.doc, doc, kinds);
		if (row === null) {
			await refuseTaken(tx, a.id);
			await insertDashboard(tx, { ...a, doc, requestId: undefined });
		}
		const version = await commit(
			tx,
			{ ...a, head: head.version, doc, basedOn: head.version, edits: [{ commands: edits }] },
			mirror,
		);
		return { dashboardId: a.id, version };
	});
	return saved;
}
