import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { MIN_SECRET_BYTES, validateModel } from "@derive-to/dashboards-core";
import { schemaDiff } from "derive-dashboards";
import { BASES, shadcnBase } from "./add";
import { introspects } from "./check";
import { type CliConfig, loadConfig } from "./config";
import type { Io } from "./io";
import { PackageJson, readJson } from "./json";
import { LAYER_LINE, layerOrder } from "./layers";

/** One thing the doctor looked at: fine, or what is wrong and the one step that fixes it. */
type Finding = { ok: true; what: string } | { ok: false; what: string; fix: string };

const ok = (what: string): Finding => ({ ok: true, what });
const bad = (what: string, fix: string): Finding => ({ ok: false, what, fix });

/** A package's version as installed in the app, else the range it lists, else undefined. */
function versionOf(cwd: string, name: string, listed: Record<string, string>): string | undefined {
	try {
		const file = join(cwd, "node_modules", name, "package.json");
		return readJson(file, PackageJson).version;
	} catch {
		return listed[name];
	}
}

const plural = (n: number, word: string) => `${String(n)} ${word}${n === 1 ? "" : "s"}`;

/** A version's major and minor, as numbers: "^18.3.1" is [18, 3]. */
function majorMinor(version: string): readonly [number, number] {
	const found = /(\d+)(?:\.(\d+))?/u.exec(version);
	return [Number(found?.[1] ?? "0"), Number(found?.[2] ?? "0")];
}

/** A peer and the versions the library runs on: from `from` (major, minor) through the major `to`. */
type Peer = { name: string; from: readonly [number, number]; to: number; by: string };
const PEERS: readonly Peer[] = [
	{ name: "react", from: [18, 2], to: 19, by: "derive-dashboards/react" },
	{ name: "react-dom", from: [18, 2], to: 19, by: "derive-dashboards/react" },
	{
		name: "recharts",
		from: [3, 0],
		to: 3,
		by: "derive-dashboards/recharts (the built-in charts)",
	},
];

/** A peer's installed version against what the library runs on. */
function peerFinding(peer: Peer, version: string): Finding {
	const [major, minor] = majorMinor(version);
	const [fromMajor, fromMinor] = peer.from;
	const older = major < fromMajor || (major === fromMajor && minor < fromMinor);
	if (!older && major <= peer.to) return ok(`${peer.name} ${version}`);
	const what = older
		? `older than ${peer.by} needs`
		: `newer than the major ${peer.by} is built for`;
	return bad(`${peer.name} ${version} is ${what}`, `npm install ${peer.name}@^${String(peer.to)}`);
}

/** The app's own dependencies, as its package.json lists them; undefined with no package.json. */
function dependenciesOf(cwd: string): Record<string, string> | undefined {
	const file = join(cwd, "package.json");
	if (!existsSync(file)) return undefined;
	const manifest = readJson(file, PackageJson);
	return { ...manifest.devDependencies, ...manifest.dependencies };
}

/** The peers the React parts need, at the versions they run on, each when it is used. */
function peers(cwd: string): Finding[] {
	const deps = dependenciesOf(cwd);
	if (deps === undefined) return [bad("No package.json here", "Run this in your app's folder.")];
	if (deps["derive-dashboards"] === undefined)
		return [bad("derive-dashboards is not installed", "npm install derive-dashboards")];
	return PEERS.flatMap((peer) => {
		const version = versionOf(cwd, peer.name, deps);
		if (version === undefined) return peer.name === "react" ? [ok("No React: server only")] : [];
		return [peerFinding(peer, version)];
	});
}

/** The shadcn base, when the app has components.json: one the copied filter bar is written for. */
function shadcn(cwd: string): Finding[] {
	if (!existsSync(join(cwd, "components.json"))) return [];
	const base = shadcnBase(cwd);
	return BASES.has(base)
		? [ok(`shadcn on ${base === "base" ? "Base UI" : "Radix"}`)]
		: [
				bad(
					`shadcn on ${base}`,
					"The copied filter bar needs Radix or Base UI; keep the built-in bar.",
				),
			];
}

/** A Tailwind app's layer order, so Tailwind's reset does not undo the theme. */
function layers(cwd: string): Finding[] {
	const found = layerOrder(cwd);
	if (found === undefined) return [];
	return found.ok
		? [ok(`${found.file} puts the theme above Tailwind's reset`)]
		: [bad(`${found.file} does not name the layer order`, `Add at its top: ${LAYER_LINE}`)];
}

/** The seal secret the server reads (quick start step 4), long enough to be a key. */
function secret(env: NodeJS.ProcessEnv): Finding {
	const value = env["DASHBOARDS_SECRET"];
	if (value === undefined || value === "")
		return bad(
			"DASHBOARDS_SECRET is not set",
			"Set it to the same long random value on every instance (openssl rand -base64 32), and pass it as deriveDashboards({ secret }).",
		);
	return new TextEncoder().encode(value).length >= MIN_SECRET_BYTES
		? ok("DASHBOARDS_SECRET is set")
		: bad(
				`DASHBOARDS_SECRET is shorter than ${MIN_SECRET_BYTES} bytes`,
				"Use openssl rand -base64 32.",
			);
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Whether the connection answers: it reads the database's catalog, as check does. */
async function reachable(config: CliConfig): Promise<Finding> {
	const connection =
		config.connection ?? Object.values(config.connections ?? {}).find((c) => introspects(c));
	if (connection === undefined)
		return config.connections === undefined
			? bad("The config has no connection", "Add connection: nodePostgres(pool).connection.")
			: ok("Connections are custom sources (derive-dashboards check --conformance checks them)");
	try {
		await connection.introspect();
		return ok("Connection answers (derive-dashboards check proves the model against it)");
	} catch (error) {
		return bad("Connection does not answer", messageOf(error));
	}
}

/** The config's model, connection and store, each checked as far as reading allows. */
export async function configured(config: CliConfig): Promise<Finding[]> {
	const model = config.model;
	const issues = model === undefined ? [] : validateModel(model);
	const found: Finding[] = [
		model === undefined
			? bad("The config has no model", "derive-dashboards init writes one.")
			: issues.length === 0
				? ok(`Model: ${plural(Object.keys(model.sources).length, "source")}`)
				: bad(`Model: ${String(issues.length)} problems`, "derive-dashboards check lists them."),
		await reachable(config),
	];
	if (config.database === undefined)
		return [...found, ok("No store: viewing works; editing needs one (docs/store.md)")];
	let missing: number;
	try {
		const diff = await schemaDiff(config.database);
		missing = diff.tables.length + diff.columns.length;
	} catch (error) {
		return [...found, bad("Store: could not read its tables", messageOf(error))];
	}
	return [
		...found,
		missing === 0
			? ok("Store: every dd_ table and column is there")
			: bad(
					`Store: ${String(missing)} tables or columns missing`,
					"derive-dashboards create-tables",
				),
	];
}

/** The config, or what is wrong with it as a finding. */
async function configOrFinding(cwd: string, path: string | undefined) {
	const file = path ?? "derive-dashboards.config.ts";
	if (!existsSync(resolve(cwd, file)))
		return bad(
			`No ${file}`,
			"Make one that default-exports defineConfig({ ... }); see docs/cli.md.",
		);
	try {
		return await loadConfig(cwd, path);
	} catch (error) {
		return bad(`${file} does not load`, messageOf(error));
	}
}

/**
 * Looks over a setup and says what is missing, each with its fix: the config, its model,
 * connection and store, the seal secret, the React peers and the shadcn base. It only reads. The
 * exit code is 0 when everything is in place, 1 when something needs fixing.
 */
export async function doctor(io: Io, flags: { config?: string }, env = process.env) {
	const config = await configOrFinding(io.cwd, flags.config);
	const fromConfig = "ok" in config ? [config] : await configured(config);
	const findings = [
		...fromConfig,
		secret(env),
		...peers(io.cwd),
		...shadcn(io.cwd),
		...layers(io.cwd),
	];
	for (const f of findings) {
		if (f.ok) io.out(`  ok    ${f.what}`);
		else io.out(`  fix   ${f.what}\n        → ${f.fix}`);
	}
	const left = findings.filter((f) => !f.ok).length;
	io.out(left === 0 ? "Everything here is in place." : `${String(left)} to fix.`);
	io.out(
		"Not checked here: where the handler is mounted and the React provider. Open the app: a wrong mount says NO_HANDLER, a page from another origin names trustedOrigins.",
	);
	if ("close" in config) await config.close?.();
	return left === 0 ? 0 : 1;
}
