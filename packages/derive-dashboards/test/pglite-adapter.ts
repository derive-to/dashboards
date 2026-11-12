import type { PGlite } from "@electric-sql/pglite";
import { type SqlRunner, sqlAdapter } from "../src/adapter/index";

type Session = Pick<PGlite, "query" | "exec">;

function runner(db: Session, begin?: PGlite["transaction"]): SqlRunner {
	const self: SqlRunner = {
		dialect: "postgres",
		async run(statement) {
			const text = statement.strings.reduce(
				(all, part, i) => (i === 0 ? part : `${all}$${i}${part}`),
				"",
			);
			const result = await db.query<Record<string, unknown>>(text, [...statement.values]);
			return { rows: result.rows, affected: result.affectedRows ?? 0 };
		},
		transaction: (fn) => {
			if (begin === undefined) throw new Error("PGlite does not nest transactions.");
			return begin((tx) => fn(runner(tx)));
		},
		async execute(ddl) {
			await db.exec(ddl);
		},
		lock: (fn) => fn(self),
	};
	return self;
}

/** The shared SQL adapter over PGlite, for the runtime's own tests: placeholders numbered as Postgres wants. */
export const pgliteAdapter = (db: PGlite) =>
	sqlAdapter(
		"pglite",
		runner(db, (fn) => db.transaction(fn)),
	);
