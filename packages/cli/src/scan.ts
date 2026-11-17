import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { type CliConfig, readConnection } from "./config";
import { type Detected, describeTenant, detect } from "./detect";
import type { Io } from "./io";
import { PackageJson, readJson } from "./json";
import { appDeps } from "./workspace";

/** What a package is, and the npm names that say so. */
type Rule = readonly [label: string, packages: readonly string[]];

// Order matters: a meta-framework before the server it runs on.
const FRAMEWORKS: readonly Rule[] = [
	["next", ["next"]],
	["tanstack-start", ["@tanstack/react-start"]],
	["react-router", ["@react-router/dev", "@remix-run/node"]],
	["sveltekit", ["@sveltejs/kit"]],
	["nuxt", ["nuxt"]],
	["hono", ["hono"]],
	["fastify", ["fastify"]],
	["express", ["express"]],
	["elysia", ["elysia"]],
];
const AUTH: readonly Rule[] = [
	["better-auth", ["better-auth"]],
	["clerk", ["@clerk/nextjs", "@clerk/express", "@clerk/backend", "@clerk/react-router"]],
	["authjs", ["next-auth", "@auth/core", "@auth/express"]],
	["supabase", ["@supabase/ssr", "@supabase/supabase-js"]],
	["lucia", ["lucia"]],
	["workos", ["@workos-inc/authkit-nextjs", "@workos-inc/node"]],
];
const ORMS: readonly Rule[] = [
	["prisma", ["prisma", "@prisma/client"]],
	["drizzle", ["drizzle-orm"]],
	["kysely", ["kysely"]],
	["typeorm", ["typeorm"]],
	["sequelize", ["sequelize"]],
	["knex", ["knex"]],
	["mikro-orm", ["@mikro-orm/core"]],
];
const DRIVERS: readonly Rule[] = [
	[
		"postgres",
		["pg", "postgres", "@neondatabase/serverless", "@vercel/postgres", "@electric-sql/pglite"],
	],
	["mysql", ["mysql2", "mysql", "@planetscale/database"]],
	["sqlite", ["better-sqlite3", "@libsql/client", "sqlite3"]],
];
const LOCKS: readonly (readonly [string, string])[] = [
	["pnpm", "pnpm-lock.yaml"],
	["bun", "bun.lock"],
	["bun", "bun.lockb"],
	["yarn", "yarn.lock"],
	["npm", "package-lock.json"],
];

/** What `scan` finds: the app's stack from package.json, and with a config, its database. */
export type Scan = {
	app: {
		packageManager: string;
		framework?: string;
		auth?: string;
		orm?: string;
		databases: string[];
		react?: string;
		shadcn: boolean;
		installed: boolean;
		config: boolean;
		/** In a monorepo: the package with the web framework, where the page and route go. */
		workspace?: { dir: string; name?: string };
	};
	database?: { tables: number; dialect: string } & Detected;
	/** What to do next, in order. */
	next: string[];
};

const first = (deps: Record<string, string>, rules: readonly Rule[]) =>
	rules.find(([, names]) => names.some((n) => deps[n] !== undefined))?.[0];

/** The package manager by its lockfile, here or in a folder above (a workspace's root); npm without one. */
function managerOf(cwd: string): string {
	for (let dir = cwd; ; dir = dirname(dir)) {
		const found = LOCKS.find(([, lock]) => existsSync(join(dir, lock)))?.[0];
		if (found !== undefined) return found;
		if (dirname(dir) === dir) return "npm";
	}
}

/** A package's installed version, when node_modules has it. */
function installed(cwd: string, name: string): string | undefined {
	const file = join(cwd, "node_modules", name, "package.json");
	return existsSync(file) ? readJson(file, PackageJson).version : undefined;
}

/**
 * What the app runs on. In a monorepo the root rarely says: the framework comes from the
 * workspace package that has one (apps first), and auth, ORM and drivers from any package.
 */
/** The parts of the app scan may not find: framework, auth, ORM, React, and its workspace package. */
function stackOf(cwd: string, deps: ReturnType<typeof appDeps>) {
	const { own, all, web } = deps;
	const framework = first(own, FRAMEWORKS);
	const auth = first(own, AUTH) ?? first(all, AUTH);
	const orm = first(own, ORMS) ?? first(all, ORMS);
	const react = installed(cwd, "react") ?? own["react"];
	return {
		...(framework === undefined ? {} : { framework }),
		...(auth === undefined ? {} : { auth }),
		...(orm === undefined ? {} : { orm }),
		...(react === undefined ? {} : { react }),
		...(web === undefined
			? {}
			: { workspace: { dir: web.dir, ...(web.name === undefined ? {} : { name: web.name }) } }),
	};
}

function appOf(cwd: string): Scan["app"] {
	const deps = appDeps(cwd, (d) => first(d, FRAMEWORKS) !== undefined);
	const databases = DRIVERS.filter(([, names]) => names.some((n) => deps.all[n] !== undefined));
	return {
		packageManager: managerOf(cwd),
		...stackOf(cwd, deps),
		databases: databases.map(([label]) => label),
		shadcn: existsSync(join(cwd, deps.web?.dir ?? "", "components.json")),
		installed: deps.own["derive-dashboards"] !== undefined,
		config: existsSync(join(cwd, "derive-dashboards.config.ts")),
	};
}

/** How to add the package where the app is: the workspace package in a monorepo. */
function installStep(app: Scan["app"]): string {
	const name = app.workspace?.name;
	if (name === undefined) return `${app.packageManager} add derive-dashboards`;
	if (app.packageManager === "pnpm") return `pnpm --filter ${name} add derive-dashboards`;
	if (app.packageManager === "yarn") return `yarn workspace ${name} add derive-dashboards`;
	if (app.packageManager === "bun")
		return `bun add derive-dashboards --cwd ${app.workspace?.dir ?? "."}`;
	return `npm install derive-dashboards -w ${app.workspace?.dir ?? "."}`;
}

/** The steps before the database can be read: install, a Postgres to read, a config. */
function setupSteps(app: Scan["app"]): string[] {
	return [
		...(app.installed ? [] : [installStep(app)]),
		...(app.databases.length > 0 && !app.databases.includes("postgres")
			? [
					`The app's database is ${app.databases.join(", ")}: the built-in engine reads Postgres. Use a custom data layer (docs/custom-data-layer.md) or stop here.`,
				]
			: []),
		...(app.config
			? []
			: [
					app.workspace === undefined
						? "Write derive-dashboards.config.ts with the app's Postgres connection (docs/cli.md)."
						: `Write derive-dashboards.config.ts here, at the repo root, with the app's Postgres connection, and run the CLI from here; the route and page go in ${app.workspace.dir} (skill: references/monorepos.md).`,
				]),
	];
}

/** How to run init: with the tenant scan is sure of, with none, or after asking. */
function initStep(database: NonNullable<Scan["database"]>): string {
	if ("candidate" in database.pick) {
		const { table, column } = database.pick.candidate;
		return `derive-dashboards init --tenant auto   (picks ${table}.${column}; confirm with the user)`;
	}
	return database.tenants.length === 0
		? "derive-dashboards init   (one tenant)"
		: "Ask the user which tenant is right, then derive-dashboards init --tenant key=column";
}

/** The steps left, from what is there: the same order the skill follows. */
function nextSteps(found: Omit<Scan, "next">): string[] {
	const { app, database } = found;
	if (database === undefined)
		return [...setupSteps(app), "Run scan again once the config connects, to find the tenant."];
	const viewer =
		app.auth === undefined
			? "Write viewer(request) from the app's session (skill: references/auth.md)."
			: `Write viewer(request) with the ${app.auth} recipe (skill: references/auth.md).`;
	return [
		...setupSteps(app),
		initStep(database),
		"derive-dashboards check",
		"derive-dashboards add dashboards",
		viewer,
		`Mount the handler for ${app.framework ?? "the app's server"} (skill: references/frameworks.md).`,
		"derive-dashboards verify",
	];
}

export async function scanOf(config: CliConfig, cwd: string): Promise<Scan> {
	const app = appOf(cwd);
	const connection = readConnection(config);
	const schema = await connection?.introspect();
	const database =
		schema === undefined || connection === undefined
			? undefined
			: { tables: schema.tables.length, dialect: connection.dialect.id, ...detect(schema) };
	const found = { app, ...(database === undefined ? {} : { database }) };
	return { ...found, next: nextSteps(found) };
}

/** The lines about the app: what it runs on. */
function appLines(app: Scan["app"]): string[] {
	const react = app.react ?? "none";
	return [
		`App: ${app.framework ?? "no framework found"}${app.workspace === undefined ? "" : ` in ${app.workspace.dir}`}, auth ${app.auth ?? "not found"}, ORM ${app.orm ?? "none"}, ${app.packageManager}.`,
		`  database drivers: ${app.databases.join(", ") || "none found"}; React ${react}${app.shadcn ? "; shadcn" : ""}.`,
	];
}

/** The lines about the database: its tenant candidates and its people. */
function databaseLines(database: NonNullable<Scan["database"]>): string[] {
	const none = database.tenants.length === 0;
	const unsure = !("candidate" in database.pick) && !none ? [`  ${database.pick.none}`] : [];
	return [
		`Database: ${String(database.tables)} tables (${database.dialect}).`,
		none ? "  tenant: none found (one tenant)" : "  tenant candidates, best first:",
		...database.tenants.map((t) => `    ${describeTenant(t)}`),
		...unsure,
		...database.owners.map(
			(o) =>
				`  people: ${o.table}, pointed at by ${o.columns.map((c) => `${c.table}.${c.column}`).join(", ") || "nothing"}`,
		),
	];
}

/** `scan`: what the app is built on and how its data splits into tenants, then the steps left. */
export async function scanCommand(
	config: CliConfig,
	flags: { json?: boolean },
	io: Io,
): Promise<number> {
	const found = await scanOf(config, io.cwd);
	if (flags.json === true) {
		io.out(JSON.stringify(found, null, 2));
		return 0;
	}
	const lines = [
		...appLines(found.app),
		...(found.database === undefined ? [] : databaseLines(found.database)),
		"Next:",
		...found.next.map((step, i) => `  ${String(i + 1)}. ${step}`),
	];
	for (const l of lines) io.out(l);
	return 0;
}
