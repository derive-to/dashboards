import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { PackageJson, readJson } from "./json";

/** One package of a monorepo: its folder (from the root), its name, and what it depends on. */
export type WorkspacePackage = { dir: string; name?: string; deps: Record<string, string> };

/** The workspace patterns: pnpm-workspace.yaml's `packages`, else package.json's `workspaces`. */
function patternsOf(root: string): string[] {
	const pnpm = join(root, "pnpm-workspace.yaml");
	if (existsSync(pnpm)) {
		const parsed: unknown = parse(readFileSync(pnpm, "utf8"));
		const packages =
			typeof parsed === "object" && parsed !== null && "packages" in parsed
				? parsed.packages
				: undefined;
		return Array.isArray(packages)
			? packages.filter((p): p is string => typeof p === "string")
			: [];
	}
	const file = join(root, "package.json");
	if (!existsSync(file)) return [];
	const { workspaces } = readJson(file, PackageJson);
	return Array.isArray(workspaces) ? workspaces : (workspaces?.packages ?? []);
}

/** A pattern's folders: `apps/*` is every folder in apps, `apps/web` itself; deeper globs are not followed. */
function foldersOf(root: string, pattern: string): string[] {
	if (pattern.startsWith("!")) return [];
	if (!pattern.endsWith("/*")) return [pattern.replace(/\/$/u, "")];
	const base = pattern.slice(0, -2);
	const dir = join(root, base);
	if (!existsSync(dir)) return [];
	return readdirSync(dir, { withFileTypes: true })
		.filter((d) => d.isDirectory())
		.map((d) => `${base}/${d.name}`);
}

/** Every package of the monorepo at `root` that has a package.json; none outside a monorepo. */
export function workspacePackages(root: string): WorkspacePackage[] {
	return patternsOf(root)
		.flatMap((p) => foldersOf(root, p))
		.filter((dir) => existsSync(join(root, dir, "package.json")))
		.map((dir) => {
			const manifest = readJson(join(root, dir, "package.json"), PackageJson);
			return {
				dir,
				...(manifest.name === undefined ? {} : { name: manifest.name }),
				deps: { ...manifest.devDependencies, ...manifest.dependencies },
			};
		});
}

/** What the app depends on: its own package (the web one in a monorepo), and every package together. */
export type AppDeps = {
	own: Record<string, string>;
	all: Record<string, string>;
	web?: WorkspacePackage;
};

/**
 * The app's dependencies. Outside a monorepo, its package.json. In one whose root has no web
 * framework, the product's app: the package with a framework and the most dependencies (the
 * one that signs people in and reads the database, not the docs site).
 */
export function appDeps(cwd: string, isWeb: (deps: Record<string, string>) => boolean): AppDeps {
	const file = join(cwd, "package.json");
	const manifest = existsSync(file) ? readJson(file, PackageJson) : {};
	const root: Record<string, string> = { ...manifest.devDependencies, ...manifest.dependencies };
	const packages = workspacePackages(cwd).toSorted(
		(a, b) => Object.keys(b.deps).length - Object.keys(a.deps).length,
	);
	const web = isWeb(root) ? undefined : packages.find((p) => isWeb(p.deps));
	const all: Record<string, string> = {};
	for (const p of packages) Object.assign(all, p.deps);
	Object.assign(all, root);
	return { own: { ...root, ...web?.deps }, all, ...(web === undefined ? {} : { web }) };
}
