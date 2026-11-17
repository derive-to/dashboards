import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scanOf } from "../src/index";

/** A package.json with these dependencies. */
const manifest = (name: string, deps: string[]) =>
	JSON.stringify({ name, dependencies: Object.fromEntries(deps.map((d) => [d, "1.0.0"])) });

/** A docs site, the product's app, and the database package, as [folder, name, dependencies]. */
const PACKAGES: [string, string, string[]][] = [
	["apps/docs", "docs", ["next", "react"]],
	["apps/web", "web", ["next", "react", "better-auth", "zod", "@acme/db", "date-fns"]],
	["packages/db", "db", ["@prisma/client", "pg"]],
];

describe("scan in a monorepo", () => {
	it("finds the product's app, not its docs site, and says where to install and put the config", async () => {
		const root = await mkdtemp(join(tmpdir(), "dd-mono-"));
		await writeFile(join(root, "package.json"), manifest("acme", ["turbo"]));
		await writeFile(join(root, "pnpm-workspace.yaml"), "packages:\n  - apps/*\n  - packages/*\n");
		await writeFile(join(root, "pnpm-lock.yaml"), "");
		await Promise.all(
			PACKAGES.map(async ([dir, name, deps]) => {
				await mkdir(join(root, dir), { recursive: true });
				await writeFile(join(root, dir, "package.json"), manifest(name, deps));
			}),
		);
		const found = await scanOf({}, root);
		expect(found.app).toMatchObject({
			framework: "next",
			auth: "better-auth",
			orm: "prisma",
			databases: ["postgres"],
			packageManager: "pnpm",
			workspace: { dir: "apps/web", name: "web" },
		});
		expect(found.next.slice(0, 2)).toEqual([
			"pnpm --filter web add derive-dashboards",
			"Write derive-dashboards.config.ts here, at the repo root, with the app's Postgres connection, and run the CLI from here; the route and page go in apps/web (skill: references/monorepos.md).",
		]);
	});
});
