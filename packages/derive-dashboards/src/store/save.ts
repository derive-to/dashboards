import {
	type Author,
	canonical,
	commandsBetween,
	type DashAdapter,
	type Doc,
	documentKindIssues,
	editedKindIssues,
	type Kinds,
	type Published,
	reduceAll,
	type Tenant,
} from "@derive-to/dashboards-core";
import { loadDocument } from "@derive-to/dashboards-core/schema";
import { HttpError } from "../http";
import { commit } from "./commit";
import { savingWith } from "./mirror";
import { earlier } from "./publish";
import { dashboardRow, headDoc, insertDashboard } from "./rows";
import { KIT, type StoreRules } from "./rules";

/** A document given whole, checked as a stored one is; what is wrong is named, each at its path. */
function checkedDocument(input: unknown): Doc {
	const loaded = loadDocument(input);
	if (loaded.ok) return loaded.doc;
	const [first] = loaded.issues;
	const where = first === undefined ? "" : `${first.path.join(".")}: ${first.message}`;
	throw new HttpError(400, "DOCUMENT_INVALID", where, { issues: loaded.issues });
}

/** The version a retry of the same save already made; the same id with another document is refused. */
async function madeBefore(
	tx: DashAdapter,
	a: { id: string; author: Author; requestId: string; doc: Doc },
): Promise<number | null> {
	const done = await earlier(tx, a.id, a.requestId, a.author);
	if (done === null) return null;
	if (canonical(done.spec) !== canonical(a.doc))
		throw new HttpError(
			409,
			"REQUEST_REUSED",
			`The request id "${a.requestId}" already saved version ${String(done.n)}. Send a new one for another document.`,
		);
	return Number(done.n);
}

/** Refuses an id some other dashboard has: another tenant's, or one that was deleted. */
async function refuseTaken(tx: DashAdapter, id: string) {
	const taken = await tx.findOne({ table: "dd_dashboard", where: [{ field: "id", value: id }] });
	if (taken !== null)
		throw new HttpError(409, "DASHBOARD_ID_TAKEN", `The dashboard id "${id}" is already used.`);
}

/** What a save changes, as edits; and the document they make, so both sides of it are in one form. */
function editsOf(before: Doc | undefined, given: Doc) {
	if (before === undefined) return { edits: [], doc: given };
	const edits = commandsBetween(before, given);
	const outcome = reduceAll(before, edits);
	return { edits, doc: outcome.ok ? outcome.doc : given };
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
	const saved = await savingWith(db, { mirror, ref: a }, async (tx) => {
		const row = await dashboardRow(tx, a.tenant, { id: a.id });
		const head = row === null ? { version: 0, doc: undefined } : await headDoc(tx, row);
		const { edits, doc } = editsOf(head.doc, given);
		const before = await madeBefore(tx, { ...a, doc });
		if (before !== null) return { dashboardId: a.id, version: before };
		if (a.expectedHead !== undefined && a.expectedHead !== head.version)
			throw new HttpError(409, "VERSION_CONFLICT", "The dashboard changed. Load it again.");
		if (head.doc !== undefined && edits.length === 0)
			return { dashboardId: a.id, version: head.version };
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
