/**
 * A product with a dashboard table of its own (`boards`), still written by its older editor, kept
 * in step with the library by a `mirror`: what the saving tests share. Its form is its own: a
 * name, and one row of JSON per tile.
 */
import {
	type Author,
	commandsBetween,
	type DashAdapter,
	type Doc,
	type Mirror,
	newDoc,
	type Widget,
} from "@derive-to/dashboards-core";
import { PGlite } from "@electric-sql/pglite";
import { createTables, deriveDashboards, runOn } from "../src/index";
import { fixtureOptions } from "./fixture";
import { pgliteAdapter } from "./pglite-adapter";

/** When every board was first saved, long before the library took it in. */
export const FIRST_SAVED = "2024-03-05T10:00:00.000Z";

const db = new PGlite();
export const adapter = pgliteAdapter(db);

type Board = { name: string; tiles: Record<string, Widget>; places: Doc["tabs"][number]["layout"] };

const boardOf = (doc: Doc): Board => ({
	name: doc.meta.title,
	tiles: { ...doc.widgets },
	places: doc.tabs[0]?.layout ?? [],
});
/** A board as a document, everything a board does not hold kept from the library's. */
const documentFrom = (board: Board, current: Doc | undefined): Doc => {
	const base = current ?? newDoc(board.name);
	const [first, ...rest] = base.tabs;
	return {
		...base,
		meta: { ...base.meta, title: board.name },
		widgets: board.tiles,
		tabs: first === undefined ? [] : [{ ...first, layout: board.places }, ...rest],
	};
};

/** Makes the tables of both editors. */
export const prepare = async () => {
	await createTables(adapter);
	await db.exec(
		"CREATE TABLE boards (id text PRIMARY KEY, org text NOT NULL, board jsonb, by text, saved int NOT NULL DEFAULT 1, taken int NOT NULL DEFAULT 0)",
	);
};

const rowOf = async (tx: DashAdapter, id: string) =>
	(await runOn(tx, "SELECT board, by, saved, taken FROM boards WHERE id = $1", [id]))[0];

/** What a test can make the next `saved` or `lock` do. */
export const during: {
	saved?: () => Promise<void> | void;
	locked?: () => Promise<void>;
	/** Each save of the copy is given as its whole document, not as edits. */
	whole?: boolean;
	/** The names a board had before the library knew it, each a save of its own. */
	earlier?: readonly string[];
} = {};

const mirror: Mirror = {
	moved: async (tx, { id }) => {
		const row = await rowOf(tx, id);
		return row !== undefined && row.saved !== row.taken;
	},
	waiting: async (tx, tenant) =>
		(
			await runOn(tx, "SELECT id FROM boards WHERE org = $1 AND saved <> taken ORDER BY id", [
				Object.values(tenant)[0],
			])
		).map((row) => String(row.id)),
	lock: async (tx, { id }) => {
		await runOn(tx, "SELECT 1 FROM boards WHERE id = $1 FOR UPDATE", [id]);
	},
	earlier: (_db, _ref) =>
		Promise.resolve(
			(during.earlier ?? []).map((name) => ({
				author: { id: "first-editor" },
				document: newDoc(name),
				at: FIRST_SAVED,
			})),
		),
	changes: async (tx, { id }, current) => {
		const row = await rowOf(tx, id);
		if (row === undefined || row.board === null) return "deleted";
		const author: Author = { id: String(row.by) };
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the test wrote it
		const document = documentFrom(row.board as Board, current?.document);
		return current === undefined || during.whole === true
			? [{ author, document, at: FIRST_SAVED }]
			: [{ author, commands: commandsBetween(current.document, document) }];
	},
	saved: async (tx, { id, tenant, document, author, from }) => {
		await during.saved?.();
		if (from === "library")
			await runOn(
				tx,
				"INSERT INTO boards (id, org, board, by, saved, taken) VALUES ($1, $2, $3, $4, 1, 1) ON CONFLICT (id) DO UPDATE SET board = $3, by = $4, saved = boards.saved + 1",
				[id, Object.values(tenant)[0], JSON.stringify(boardOf(document)), author.id],
			);
		await runOn(tx, "UPDATE boards SET taken = saved WHERE id = $1", [id]);
	},
	deleted: async (tx, { id }) => {
		await runOn(tx, "DELETE FROM boards WHERE id = $1", [id]);
	},
};

const { options } = fixtureOptions();
export const dash = deriveDashboards({
	...options,
	database: adapter,
	mirror,
	access: { can: (viewer, verb) => viewer.id !== "u2" || verb === "view" },
});

/** What the older editor does: writes its own row, knowing nothing of the library. */
export async function oldSave(id: string, org: string, change: (board: Board) => Board | null) {
	const [row] = (await db.query<{ board: Board }>("SELECT board FROM boards WHERE id = $1", [id]))
		.rows;
	const next = change(row?.board ?? { name: "", tiles: {}, places: [] });
	await db.query(
		"INSERT INTO boards (id, org, board, by) VALUES ($1, $2, $3, 'old-editor') ON CONFLICT (id) DO UPDATE SET board = $3, by = 'old-editor', saved = boards.saved + 1",
		[id, org, next === null ? null : JSON.stringify(next)],
	);
}

export const boardNow = async (id: string) =>
	(await db.query<{ board: Board }>("SELECT board FROM boards WHERE id = $1", [id])).rows[0]?.board;

export const note = (text: string): Widget => ({
	kind: "text",
	title: text,
	queries: {},
	display: { body: text },
});
export const place = (widget: string, y = 0) => ({ widget, x: 0, y, w: 4, h: 3 });
export type { Board };
