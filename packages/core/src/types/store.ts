import type { Change } from "../document/diff";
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
	findOne(a: { table: TableName; where: readonly Where[] }): Promise<Row | null>;
	findMany(a: {
		table: TableName;
		where?: readonly Where[];
		orderBy?: readonly { field: string; direction: "asc" | "desc" }[];
		limit?: number;
		offset?: number;
	}): Promise<Row[]>;
	updateMany(a: { table: TableName; where: readonly Where[]; set: Row }): Promise<number>;
	deleteMany(a: { table: TableName; where: readonly Where[] }): Promise<number>;
	count(a: { table: TableName; where?: readonly Where[] }): Promise<number>;
	transaction<T>(fn: (tx: DashAdapter) => Promise<T>): Promise<T>;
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
	/** The agent whose proposal this draft was adopted from, so the version names both. */
	proposedBy?: Author;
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
	/** The agent that proposed it, when a person published an agent's proposal. */
	proposedBy?: Author;
};

/**
 * What publishing the draft now would do, computed without writing: the draft's commands
 * replayed on the current version. When nobody published since the draft started, that is the
 * draft itself.
 */
export type Preview = {
	/** The current version the preview is on top of; a publish sends it back as `head`. */
	head: number;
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

/** An agent's open draft of a dashboard, waiting for the person it acts for. */
export type Proposal = {
	dashboardId: string;
	title: string;
	agent: Author;
	baseVersion: number;
	/** The proposal's revision: adopting names it, so what goes in is what was checked. */
	revision: number;
	changes: readonly Change[];
	updatedAt: string;
};
type ByAuthor = Ref & { author: Author };

/** What the runtime reads: a tenant's dashboards and their versions. */
export interface DashboardReader {
	get(a: { tenant: Tenant; idOrKey: string }): Promise<DashboardHead | null>;
	list(a: {
		tenant: Tenant;
		cursor?: string;
		limit: number;
	}): Promise<{ items: DashboardHead[]; next?: string }>;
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
	/** The author's open draft of the target, or a new one from its current document. */
	startDraft(a: { tenant: Tenant; author: Author; target: DraftTarget }): Promise<Draft>;
	applyDraft(
		a: ByAuthor & { baseRevision: number; commands: readonly Command[] },
	): Promise<{ draft: Draft; acknowledged: readonly CommandId[] }>;
	/** Closes the draft; `removed` when the dashboard, never published, went with it. */
	discardDraft(a: ByAuthor & { expectedRevision: number }): Promise<{ removed: boolean }>;
	/** The author's open drafts of dashboards nobody has published yet. */
	unpublished(a: { tenant: Tenant; author: Author }): Promise<UnpublishedDraft[]>;
	/** Steps back the draft's last edit; the edit's commands come back so Redo can apply them again. */
	undo(
		a: ByAuthor & { expectedRevision: number },
	): Promise<{ draft: Draft; undone: readonly CommandBody[] }>;
	/** What publishing would do now, without writing anything. */
	preview(a: ByAuthor): Promise<Preview>;
	/**
	 * Moves the draft onto the current version `head`: the listed commands dropped, the listed
	 * widgets put back as they were when the draft started, every other command replayed. All
	 * must then apply, or nothing changes.
	 */
	rebase(
		a: ByAuthor & {
			expectedRevision: number;
			head: number;
			drop: readonly CommandId[];
			restore: readonly string[];
		},
	): Promise<Draft>;
	/**
	 * Publishes the draft as the next version on top of `head`, the version its preview showed.
	 * If another version was published since, nothing is published (`HEAD_MOVED`).
	 */
	publish(
		a: ByAuthor & { expectedRevision: number; requestId: string; head: number },
	): Promise<Published>;
	/** The open drafts agents made for a person, optionally of one dashboard. */
	proposals(a: { tenant: Tenant; for: string; id?: string }): Promise<Proposal[]>;
	/** Makes an agent's proposal the person's own draft, which names the agent, and closes the proposal. */
	adopt(a: ByAuthor & { agent: Author; expectedRevision: number }): Promise<Draft>;
	/** Closes an agent's proposal to this person unpublished. */
	decline(a: ByAuthor & { agent: Author }): Promise<void>;
	/** The dashboard's published versions, newest first. */
	versions(a: Ref): Promise<VersionEntry[]>;
	/**
	 * Publishes an old version's document as the next version, for everyone. Nothing is lost:
	 * the versions between stay in the history. A retry with the same `requestId` returns it.
	 */
	restore(
		a: ByAuthor & { version: number; requestId: string; expectedHead: number },
	): Promise<Published>;
}
