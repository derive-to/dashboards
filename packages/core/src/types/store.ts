import type { At, Clash } from "../document/clashes";
import type { Change, WidgetPart } from "../document/diff";
import type { Command, CommandBody, CommandId, Doc } from "../document/types";
import type { StoreDialect } from "../store/ddl";
import type { TableName } from "../store/schema";

export type Tenant = Record<string, string>;
/** An opaque concurrency token for the dashboard head. */
export type Token = string;
/** Who made a change: a person, or an agent acting for one (`for` names that person). */
export type Author = { id: string; kind?: "user" | "agent"; for?: string };

/** Reads and changes the schema on the adapter's own connection. */
export interface SchemaDriver {
	readonly dialect: StoreDialect;
	execute(statement: string): Promise<void>;
	/**
	 * The `dd_` tables' columns, from the database's catalog (`CATALOG` holds the SQL for each
	 * dialect), with the schema each table is in where the database has schemas.
	 */
	columns(): Promise<readonly { table: string; column: string; schema?: string }[]>;
}

/** A row as an adapter returns it: integers as numbers, JSON parsed, timestamps as ISO text. */
export type Row = Record<string, unknown>;

/** One condition on a field; an adapter ANDs a list of them. */
export type Where = {
	field: string;
	op?: "eq" | "ne" | "in" | "lt" | "lte" | "gt" | "gte" | "isNull" | "notNull";
	value?: unknown;
};

/**
 * What the store needs from a database, the way better-auth's adapters work: generic reads and
 * writes on the library's own tables (`TABLES`), plus three things dashboards need where auth
 * does not. `transaction` is atomic with rollback, never a sequential fallback. `classifyError`
 * tells a unique violation and a serialization failure from anything else, so the store can
 * retry or answer. `schema` runs DDL on the adapter's own connection.
 */
export interface DashAdapter {
	readonly id: string;
	create(a: { table: TableName; data: Row }): Promise<void>;
	/**
	 * Every row in one write, each with the same fields: a draft's batch of commands is one
	 * round trip. Optional: without it, the rows are created one at a time.
	 */
	createMany?(a: { table: TableName; rows: readonly Row[] }): Promise<void>;
	findOne(a: { table: TableName; where: readonly Where[] }): Promise<Row | null>;
	findMany(a: {
		table: TableName;
		/** The columns read; all of them without it. An adapter that ignores it returns more than was asked. */
		fields?: readonly string[];
		where?: readonly Where[];
		orderBy?: readonly { field: string; direction: "asc" | "desc" }[];
		limit?: number;
		offset?: number;
	}): Promise<Row[]>;
	updateMany(a: { table: TableName; where: readonly Where[]; set: Row }): Promise<number>;
	deleteMany(a: { table: TableName; where: readonly Where[] }): Promise<number>;
	count(a: { table: TableName; where?: readonly Where[] }): Promise<number>;
	transaction<T>(fn: (tx: DashAdapter) => Promise<T>): Promise<T>;
	/**
	 * A statement of the host's own, on this connection and in this transaction: how a `mirror`
	 * reads and writes the host's tables (`runOn`). Optional: a store without it has no mirror.
	 */
	run?(text: string, params: readonly unknown[]): Promise<readonly Row[]>;
	classifyError(error: unknown): "unique" | "serialization" | "other";
	readonly schema: SchemaDriver;
}

export type DashboardHead = {
	id: string;
	key?: string;
	/** The code-defined dashboard this one was customized from. */
	defaultOf?: string;
	tenant: Tenant;
	title: string;
	description?: string;
	ownerId: string;
	ownerKind: "user" | "agent";
	currentVersion: number;
	token: Token;
	doc: Doc;
	archivedAt?: string;
};

/** A dashboard as a list shows it: everything but its document, which a list never reads. */
export type DashboardSummary = Omit<DashboardHead, "doc">;

export type Draft = {
	dashboardId: string;
	authorId: string;
	generation: number;
	revision: number;
	/** The published version the draft started from; 0 for a built-in or a new dashboard. */
	baseVersion: number;
	doc: Doc;
	/** What the draft changes from the document it started from, as a person reviews it. */
	changes: readonly Change[];
	/** How many edits Undo can step back through. */
	steps: number;
};

export type StoredVersion = {
	dashboardId: string;
	version: number;
	doc: Doc;
	author: Author;
	createdAt: string;
};

/** A publish: the new version, and the version it was replayed on when someone else's came first. */
export type Published = { dashboardId: string; version: number; replayedOn?: number };

type Ref = { tenant: Tenant; id: string };

/** One published version in a dashboard's history. */
export type VersionEntry = {
	version: number;
	/** Who published it; shown only to those who may edit the dashboard. */
	author?: Author;
	createdAt: string;
	/** The version its draft started from; absent for the first. */
	basedOn?: number;
	/** The version it brought back, when it was a restore. */
	restoredFrom?: number;
};

/**
 * What publishing the draft now would do, computed without writing: the draft's commands
 * replayed on the current version. When nobody published since the draft started, that is the
 * draft itself.
 */
/** What a change of the person's and one published since both touched on a widget. */
export type OverlapPart = WidgetPart | "place" | "removed";

export type Preview = {
	/**
	 * The values both the person and someone since gave one of their own, each with what it was
	 * and what each made it. A publish keeps the person's; a rebase that names one in `theirs`
	 * takes the other. Older servers can omit it.
	 */
	clashes?: readonly Clash[];
	/** The generation whose edits this preview shows. Older hosts can omit it. */
	generation?: number;
	/** The current version the preview is on top of; a publish sends it back as `head`. */
	head: number;
	/** The draft's revision it shows; a publish sends it as `expectedRevision`, so an edit made after the review is never published unseen. */
	revision: number;
	/** The version the draft started from. */
	base: number;
	/** The document a publish makes; a change that no longer applies is left out. */
	doc: Doc;
	/** What the publish changes from the current version. */
	changes: readonly Change[];
	/** What others published since the draft started; empty when nobody did. */
	since: readonly Change[];
	/** The changes that no longer apply, each with why; a publish waits until each is decided. */
	refused: readonly Refusal[];
	/**
	 * The person's changes to a part of a widget (title, kind, display, query, place) that
	 * someone else changed since the draft started, or that remove a widget they changed. They
	 * still apply on top; a client warns and offers to drop them. `parts` is what both changed,
	 * or "removed" when the person's change removes it; `widget.title` is the newer version's.
	 */
	overlaps: readonly {
		commandId: CommandId;
		widget: { id: string; title: string };
		parts: readonly OverlapPart[];
	}[];
	/** Who published the current version and when, when it is not the draft's own base. */
	publishedBy?: { author?: Author; at: string };
};

/** A recorded change that no longer applies on the current version, and the widget it needs. */
export type Refusal = {
	commandId: CommandId;
	body: CommandBody;
	issue: { code: string; message: string };
	/** The widget it touched, and its title in the draft, so a person can put it back. */
	widget?: { id: string; title: string };
};

/** One step of a draft's editing: the edits made as one, which Undo takes back as one. */
export type EditStep = { commands: readonly CommandBody[]; by?: Author };

/** The steps behind the author's open draft, or behind the version they published last. */
export type EditSteps = {
	/** Oldest first. */
	steps: readonly EditStep[];
	/** The published version they made, once published; Undo names it to go back on it. */
	published?: number;
	/** The open draft they are of, as a write on it names it. */
	draft?: { generation: number; revision: number };
};

type ByAuthor = Ref & { author: Author };

/** What the runtime reads: a tenant's dashboards and their versions. */
export interface DashboardReader {
	/** A dashboard by its stored id, or a built-in's copy by its key. */
	get(a: { tenant: Tenant; ref: { id: string } | { key: string } }): Promise<DashboardHead | null>;
	list(a: {
		tenant: Tenant;
		cursor?: string;
		limit: number;
	}): Promise<{ items: DashboardSummary[]; next?: string }>;
	getVersion(a: Ref & { version: number }): Promise<StoredVersion | null>;
}

/**
 * Where a draft starts: a stored dashboard by id, a built-in (its key and code document), or
 * a new one (its first document, and the request id that makes a retry create it once).
 */
export type DraftTarget =
	| { id: string }
	| { builtIn: string; doc: Doc }
	| { create: Doc; requestId?: string };

/** A dashboard only its author can see yet: made, not yet published. */
export type UnpublishedDraft = { dashboardId: string; title: string };

/** The runtime talks to this, never to tables. Every write is one transaction. */
export interface DashboardStore extends DashboardReader {
	getDraft(a: ByAuthor): Promise<Draft | null>;
	/**
	 * The document tiles run against for a draft, read without its changes or undo steps:
	 * `"draft"` is the draft as it is, `"merged"` what publishing it would make now (the
	 * draft's commands replayed on the current version, those that no longer apply left out).
	 * Null when the author has no open draft.
	 */
	draftDocument(a: ByAuthor & { as: "draft" | "merged" }): Promise<Doc | null>;
	/** The author's open draft of the target, or a new one from its current document. */
	startDraft(a: { tenant: Tenant; author: Author; target: DraftTarget }): Promise<Draft>;
	applyDraft(
		a: ByAuthor & {
			/** Who made the edits, when not the draft's author: an agent on the draft of its person. */
			by?: Author;
			expectedGeneration?: number;
			expectedRevision: number;
			commands: readonly Command[];
		},
	): Promise<{ draft: Draft; acknowledged: readonly CommandId[] }>;
	/** Closes the draft; `removed` when the dashboard, never published, went with it. */
	discardDraft(
		a: ByAuthor & { expectedGeneration?: number; expectedRevision: number },
	): Promise<{ removed: boolean }>;
	/** The author's open drafts of dashboards nobody has published yet. */
	unpublished(a: { tenant: Tenant; author: Author }): Promise<UnpublishedDraft[]>;
	/**
	 * Steps back the draft's last `count` steps (one unless said); their commands come back so
	 * Redo can apply them again. With `published`, the version the author published last, which
	 * must still be current: it opens a new draft with those steps of it taken back.
	 */
	undo(
		a: ByAuthor & {
			expectedGeneration?: number;
			expectedRevision: number;
			count?: number;
			published?: number;
		},
	): Promise<{ draft: Draft; undone: readonly CommandBody[] }>;
	/** The steps Undo can take back, of the open draft or of the author's last publish. */
	editSteps(a: ByAuthor): Promise<EditSteps>;
	/** What publishing would do now, without writing anything. */
	preview(a: ByAuthor): Promise<Preview>;
	/**
	 * Moves the draft onto the current version `head`: the listed commands dropped, the listed
	 * widgets put back as they were when the draft started, every other command replayed. All
	 * must then apply, or nothing changes.
	 */
	rebase(
		a: ByAuthor & {
			expectedGeneration?: number;
			expectedRevision: number;
			head: number;
			drop: readonly CommandId[];
			restore: readonly string[];
			/** The clashes to take the other person's value of, each as the preview names it (`at`). */
			theirs?: readonly At[];
		},
	): Promise<Draft>;
	/**
	 * Publishes the draft as the next version on top of `head`, the version its preview showed.
	 * If another version was published since, nothing is published (`HEAD_MOVED`).
	 */
	publish(
		a: ByAuthor & {
			expectedGeneration?: number;
			expectedRevision: number;
			requestId: string;
			head: number;
		},
	): Promise<Published>;
	/** A page of the dashboard's published versions, newest first, before a version when given (at most 50). */
	versions(a: Ref & { before?: number; limit?: number }): Promise<VersionEntry[]>;
	/**
	 * The published versions after `after`, oldest first: every one once and in order, for a copy
	 * kept outside this database that remembers the last it took. Asked again, it goes on from there.
	 */
	versionsSince(a: Ref & { after: number; limit?: number }): Promise<StoredVersion[]>;
	/**
	 * Saves a whole document as the next version, or makes the dashboard with this id: how an app
	 * with its own editor, an import or a template saves. What is stored is the edits it amounts
	 * to, so open drafts merge onto it as onto any publish. The same `requestId` saves once, and a
	 * document that changes nothing makes no version.
	 */
	saveDocument(
		a: ByAuthor & {
			document: unknown;
			requestId: string;
			/** Refused with VERSION_CONFLICT when another version is current. */
			expectedHead?: number;
		},
	): Promise<Published>;
	/**
	 * Publishes an old version's document as the next version, for everyone. Nothing is lost:
	 * the versions between stay in the history. A retry with the same `requestId` returns it.
	 */
	restore(
		a: ByAuthor & { version: number; requestId: string; expectedHead: number },
	): Promise<Published>;
	/**
	 * Deletes a dashboard for everyone: it leaves every list and read, and open drafts of it
	 * close. Its versions stay. A built-in's copy is refused (`ARCHIVE_REFUSED`).
	 */
	archive(a: Ref): Promise<void>;
}
