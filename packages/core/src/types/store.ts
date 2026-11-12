import type { Command, CommandId, Doc } from "../document/types";
import type { StoreDialect } from "../store/ddl";
import type { TableName } from "../store/schema";
import type { Issue } from "./primitives";

export type Tenant = Record<string, string>;
/** An opaque concurrency token for the dashboard head. */
export type Token = string;
export type Author = { id: string };

/** Runs DDL from the adapter's own connection, under a lock per dialect. */
export interface MigrationDriver {
	readonly dialect: StoreDialect;
	execute(statement: string): Promise<void>;
	/**
	 * Runs `fn` holding the one migration lock for this database (an advisory lock on Postgres),
	 * with an adapter bound to the session that holds it.
	 */
	lock<T>(fn: (locked: DashAdapter) => Promise<T>): Promise<T>;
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
 * retry or answer. `migration` runs DDL on the adapter's own connection.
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
	readonly migration: MigrationDriver;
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
	currentVersion: number;
	token: Token;
	doc: Doc;
	archivedAt?: string;
};

export type Draft = {
	dashboardId: string;
	authorId: string;
	generation: number;
	state: "open" | "closed";
	revision: number;
	baseVersion: number;
	doc: Doc;
};

export type StoredVersion = {
	dashboardId: string;
	version: number;
	doc: Doc;
	author: Author;
	createdAt: string;
};

export type Conflict = {
	path: readonly (string | number)[];
	base: unknown;
	head: unknown;
	draft: unknown;
};
export type Dropped = { path: readonly (string | number)[]; reason: string };
export type MergeResult = {
	doc: Doc;
	conflicts: readonly Conflict[];
	dropped: readonly Dropped[];
	issues: readonly Issue[];
};

export type StoredMerge = {
	id: string;
	baseVersion: number;
	headVersion: number;
	draftGeneration: number;
	draftRevision: number;
	result: MergeResult;
};

type Ref = { tenant: Tenant; id: string };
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

/** The runtime talks to this, never to tables. Every write is one transaction. */
export interface DashboardStore extends DashboardReader {
	getDraft(a: ByAuthor): Promise<Draft | null>;
	create(a: {
		tenant: Tenant;
		author: Author;
		doc: Doc;
		key?: string;
		requestId: string;
	}): Promise<DashboardHead>;
	archive(a: Ref & { expected: Token }): Promise<void>;
	applyDraft(
		a: ByAuthor & { baseRevision: number; commands: readonly Command[] },
	): Promise<{ draft: Draft; acknowledged: readonly CommandId[] }>;
	saveMerge(a: ByAuthor & Omit<StoredMerge, "id">): Promise<{ mergeId: string }>;
	getMerge(a: ByAuthor & { mergeId: string }): Promise<StoredMerge | null>;
	rebaseDraft(a: ByAuthor & { mergeId: string }): Promise<Draft>;
	discardDraft(a: ByAuthor & { expectedDraftRevision: number }): Promise<void>;
	publish(
		a: ByAuthor & { expected: Token; expectedDraftRevision: number; requestId: string; doc: Doc },
	): Promise<StoredVersion>;
	restore(
		a: ByAuthor & { expected: Token; requestId: string; fromVersion: number },
	): Promise<StoredVersion>;
}
