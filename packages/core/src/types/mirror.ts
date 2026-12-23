import type { CommandBody, Doc } from "../document/types";
import type { Author, DashAdapter, Tenant } from "./store";

/** The dashboard a mirror is asked about. */
export type MirrorRef = { tenant: Tenant; id: string };

/** One save made on the copy: the edits it amounts to, or the whole document of a new dashboard. */
export type MirrorChange = {
	author: Author;
	message?: string;
	/** When it was saved, as ISO text, where the copy knows: a history taken in keeps its dates. */
	at?: string;
} & ({ commands: readonly CommandBody[] } | { document: Doc });

/** A version as the copy is told of it. */
export type MirroredVersion = MirrorRef & {
	version: number;
	document: Doc;
	author: Author;
	/** The save it came from: the library's own, or one made on the copy and taken in. */
	from: "library" | "mirror";
};

/**
 * A copy of each dashboard kept in step in the same database, in a form of the host's own: a
 * product's dashboard table, while its old editor or another app still reads and writes it. Every
 * save the library makes is written to it in the same transaction, and every save made on it is
 * taken in, as versions, before the library reads or saves again. Neither can then lose the other's.
 *
 * A `tx` is the library's transaction: `runOn(tx, sql, params)` runs the host's own statement in
 * it. Anything thrown cancels the save.
 */
export type Mirror = {
	/** Whether the copy was saved since it was last in step. Asked on every read, so make it one lookup by key. */
	moved(db: DashAdapter, ref: MirrorRef): Promise<boolean>;
	/** The tenant's dashboards saved on the copy since they were last in step, taken in before a list. */
	waiting(db: DashAdapter, tenant: Tenant): Promise<readonly string[]>;
	/** Locks the copy for the rest of the transaction, before the library locks anything of its own. */
	lock(tx: DashAdapter, ref: MirrorRef): Promise<void>;
	/**
	 * The saves made before the library had the dashboard, oldest first: they are its first
	 * versions, before what `changes` says. Asked once, with nothing locked and in no
	 * transaction, so they may be read from somewhere slow. Without it a dashboard's history
	 * starts with `changes`.
	 */
	earlier?(db: DashAdapter, ref: MirrorRef): Promise<readonly MirrorChange[]>;
	/**
	 * The saves made on the copy since it was last in step, oldest first, each worked out on
	 * `current`, the library's document (none for a dashboard it does not have yet); or "deleted".
	 */
	changes(
		tx: DashAdapter,
		ref: MirrorRef,
		current: { version: number; document: Doc } | undefined,
	): Promise<readonly MirrorChange[] | "deleted">;
	/**
	 * A version was saved, or the copy's own saves were all taken in (`from: "mirror"`, once, with
	 * the version they led to): write the copy for the first, and note both are in step for either.
	 */
	saved(tx: DashAdapter, version: MirroredVersion): Promise<void>;
	/** The dashboard was deleted here: delete the copy. */
	deleted(tx: DashAdapter, ref: MirrorRef): Promise<void>;
};
