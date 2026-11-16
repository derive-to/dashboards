import type { PGlite } from "@electric-sql/pglite";
import { faker } from "@faker-js/faker";

/** The host's own schema: plain tables, nothing dashboards-specific. */
export const SCHEMA = `
CREATE TABLE person (id text PRIMARY KEY, org_id text NOT NULL, name text NOT NULL, team text NOT NULL);
CREATE TABLE project (id text PRIMARY KEY, org_id text NOT NULL, name text NOT NULL, team text NOT NULL);
CREATE TABLE task (
	id text PRIMARY KEY,
	project_id text NOT NULL REFERENCES project (id),
	assignee_id text REFERENCES person (id),
	status text NOT NULL,
	priority text NOT NULL,
	hours numeric(8, 2),
	created_at timestamptz NOT NULL,
	closed_at timestamptz
);
CREATE TABLE invoice (
	id text PRIMARY KEY,
	org_id text NOT NULL,
	plan text NOT NULL,
	amount_cents bigint NOT NULL,
	issued_on date NOT NULL
);`;

const TEAMS = ["design", "platform", "growth"] as const;
const ORGS = ["acme", "globex"] as const;
const DAY = 86_400_000;

type Row = readonly (string | number | null)[];

async function insert(db: PGlite, table: string, columns: readonly string[], rows: readonly Row[]) {
	const width = columns.length;
	const tuples = rows.map(
		(_r, i) => `(${columns.map((_c, j) => `$${i * width + j + 1}`).join(", ")})`,
	);
	await db.query(
		`INSERT INTO ${table} (${columns.join(", ")}) VALUES ${tuples.join(", ")}`,
		rows.flat(),
	);
}

function people(org: string): Row[] {
	return Array.from({ length: 12 }, (_v, i) => [
		`${org}-u${i}`,
		org,
		faker.person.fullName(),
		TEAMS[i % 3] ?? "design",
	]);
}

function projects(org: string): Row[] {
	return TEAMS.flatMap((team, t) =>
		[0, 1].map((n) => [`${org}-p${t * 2 + n}`, org, faker.commerce.productName(), team]),
	);
}

function task(org: string, i: number, now: number): Row {
	const created =
		now - faker.number.int({ min: 0, max: 90 }) * DAY - faker.number.int({ max: DAY });
	const done = faker.datatype.boolean({ probability: 0.6 });
	const closed = done ? created + (faker.number.int({ min: 1, max: 20 }) * DAY) / 4 : null;
	return [
		`${org}-t${i}`,
		`${org}-p${faker.number.int({ max: 5 })}`,
		faker.datatype.boolean({ probability: 0.9 })
			? `${org}-u${faker.number.int({ max: 11 })}`
			: null,
		done ? "done" : faker.helpers.arrayElement(["todo", "doing", "review"]),
		faker.helpers.arrayElement(["low", "medium", "high", "urgent"]),
		faker.datatype.boolean({ probability: 0.85 })
			? faker.number.float({ min: 0.25, max: 16, fractionDigits: 2 })
			: null,
		new Date(created).toISOString(),
		closed === null || closed > now ? null : new Date(closed).toISOString(),
	];
}

function invoice(org: string, i: number, now: number): Row {
	const plan = faker.helpers.arrayElement(["starter", "team", "business"]);
	const base = { starter: 2_900, team: 9_900, business: 49_900 }[plan];
	const issued = new Date(now - faker.number.int({ min: 0, max: 180 }) * DAY);
	return [
		`${org}-i${i}`,
		org,
		plan,
		base * faker.number.int({ min: 1, max: 12 }),
		issued.toISOString().slice(0, 10),
	];
}

/** Creates the host's tables and fills them with the same fake data every time. */
export async function seed(db: PGlite, now: number): Promise<void> {
	faker.seed(42);
	await db.exec(SCHEMA);
	const rows = ORGS.map((org) => ({
		people: people(org),
		projects: projects(org),
		tasks: Array.from({ length: 1500 }, (_v, i) => task(org, i, now)),
		invoices: Array.from({ length: 150 }, (_v, i) => invoice(org, i, now)),
	}));
	await insert(
		db,
		"person",
		["id", "org_id", "name", "team"],
		rows.flatMap((r) => r.people),
	);
	await insert(
		db,
		"project",
		["id", "org_id", "name", "team"],
		rows.flatMap((r) => r.projects),
	);
	const taskColumns = [
		"id",
		"project_id",
		"assignee_id",
		"status",
		"priority",
		"hours",
		"created_at",
		"closed_at",
	];
	for (const r of rows) await insert(db, "task", taskColumns, r.tasks);
	await insert(
		db,
		"invoice",
		["id", "org_id", "plan", "amount_cents", "issued_on"],
		rows.flatMap((r) => r.invoices),
	);
}
