import type { Command, CommandId, Doc } from "../document/types";
import type { Issue } from "./primitives";

export type Tenant = Record<string, string>;
/** An opaque concurrency token for the dashboard head. */
export type Token = string;
export type Author = { id: string };

/** Runs DDL from the adapter's own connection, under a lock per dialect. */
export interface MigrationDriver {
	readonly dialect: "postgres" | "sqlite";
	execute(statement: string): Promise<void>;
	lock<T>(fn: () => Promise<T>): Promise<T>;
}

export type DashboardHead = {
	id: string;
	key?: string;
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

/** The runtime talks to this, never to tables. Every write is one transaction. */
export interface DashboardStore {
	get(a: { tenant: Tenant; idOrKey: string }): Promise<DashboardHead | null>;
	list(a: {
		tenant: Tenant;
		cursor?: string;
		limit: number;
	}): Promise<{ items: DashboardHead[]; next?: string }>;
	getVersion(a: Ref & { version: number }): Promise<StoredVersion | null>;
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
