import { readFileSync } from "node:fs";
import { z } from "zod";

/** A JSON file read as `schema` says it is; throws when it is not JSON or not that shape. */
export function readJson<T>(file: string, schema: z.ZodType<T>): T {
	return schema.parse(JSON.parse(readFileSync(file, "utf8")) as unknown);
}

const deps = z.record(z.string(), z.string()).optional();

/** The parts of a package.json the CLI reads. */
export const PackageJson = z.object({
	name: z.string().optional(),
	version: z.string().optional(),
	workspaces: z
		.union([z.array(z.string()), z.object({ packages: z.array(z.string()).optional() })])
		.optional(),
	dependencies: deps,
	devDependencies: deps,
});

/** The parts of a shadcn app's components.json the CLI reads. */
export const ComponentsJson = z.object({
	base: z.string().optional(),
	style: z.string().optional(),
	tailwind: z.object({ css: z.string().optional() }).optional(),
});
