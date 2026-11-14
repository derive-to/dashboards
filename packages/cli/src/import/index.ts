import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { extname, join, relative, resolve } from "node:path";
import { parse } from "yaml";
import { importCube } from "./cube";
import { type CubeFile, CubeFileSchema } from "./cube-schema";
import { importDbt } from "./dbt";
import { ManifestSchema } from "./dbt-schema";
import type { Imported } from "./draft";

export { buildModel } from "./build";
export { catalogOf } from "./catalog";

/** dbt's compiled semantic layer: the manifest itself, or the project or target folder that holds it. */
async function manifestPath(path: string): Promise<string> {
	if (!(await stat(path)).isDirectory()) {
		if (extname(path) === ".yml" || extname(path) === ".yaml")
			throw new Error(
				`${path} is dbt YAML. Run \`dbt parse\` and pass target/semantic_manifest.json, the compiled semantic layer.`,
			);
		return path;
	}
	const found = [
		join(path, "target", "semantic_manifest.json"),
		join(path, "semantic_manifest.json"),
	].find((p) => existsSync(p));
	if (found === undefined)
		throw new Error(
			`${path} has no target/semantic_manifest.json. Run \`dbt parse\` in the project first.`,
		);
	return found;
}

async function readDbt(path: string): Promise<Imported> {
	const file = await manifestPath(path);
	const parsed = ManifestSchema.safeParse(JSON.parse(await readFile(file, "utf8")));
	if (!parsed.success)
		throw new Error(
			`${file} is not a dbt semantic manifest:\n${parsed.error.issues
				.map((i) => `  ${i.path.map(String).join(".") || "(top)"}: ${i.message}`)
				.join("\n")}`,
		);
	return importDbt(parsed.data);
}

const YAML = new Set([".yml", ".yaml"]);
const SCRIPT = new Set([".js", ".ts", ".mjs", ".cjs"]);

type Read = { cubes: CubeFile[]; notes: string[] };

const skipped = (note: string): Read => ({ cubes: [], notes: [note] });

/** A Cube model file's cubes, or a note on why it is not read. */
async function cubeFile(file: string, name: string): Promise<Read> {
	if (SCRIPT.has(extname(file)))
		return skipped(
			`Not imported: ${name}, a JavaScript model; convert it to YAML, or add its cubes by hand.`,
		);
	if (!YAML.has(extname(file))) return { cubes: [], notes: [] };
	try {
		const parsed = CubeFileSchema.safeParse(parse(await readFile(file, "utf8")));
		return parsed.success
			? { cubes: [parsed.data], notes: [] }
			: skipped(
					`Not imported: ${name}, which is not a Cube model (${parsed.error.issues
						.slice(0, 3)
						.map((i) => `${i.path.map(String).join(".") || "(top)"}: ${i.message}`)
						.join("; ")}).`,
				);
	} catch (error) {
		return skipped(
			`Not imported: ${name}, which does not parse as YAML (templated?): ${error instanceof Error ? error.message : String(error)}`,
		);
	}
}

async function readCube(path: string): Promise<Imported> {
	const folder = (await stat(path)).isDirectory();
	const files = folder
		? (await readdir(path, { recursive: true })).toSorted().map((f) => join(path, f))
		: [path];
	const read = await Promise.all(
		files.map((file) => cubeFile(file, folder ? relative(path, file) : file)),
	);
	return importCube(
		read.flatMap((r) => r.cubes),
		read.flatMap((r) => r.notes),
	);
}

/** Another semantic layer's definitions, read from `path` (relative to `cwd`). */
export function readImport(from: string, path: string | undefined, cwd: string): Promise<Imported> {
	if (path === undefined) return Promise.reject(new Error(`init --from ${from} needs a path.`));
	const at = resolve(cwd, path);
	if (!existsSync(at)) return Promise.reject(new Error(`There is no ${path} in ${cwd}.`));
	if (from === "dbt") return readDbt(at);
	if (from === "cube") return readCube(at);
	return Promise.reject(new Error(`--from is dbt or cube, not "${from}".`));
}
