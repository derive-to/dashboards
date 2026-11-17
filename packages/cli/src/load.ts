import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createJiti } from "jiti";

/**
 * Loads a TypeScript or JavaScript module of the host's the way their app would: imports without
 * an extension, enums, and the path aliases of the nearest tsconfig, on any Node the CLI runs on.
 * A missing file says where it looked and what to make.
 */
export async function loadModule(cwd: string, path: string, hint: string): Promise<unknown> {
	const file = resolve(cwd, path);
	if (!existsSync(file)) throw new Error(`There is no ${path} in ${cwd}. ${hint}`);
	try {
		return await createJiti(file, { interopDefault: false, tsconfigPaths: true }).import(file);
	} catch (error) {
		// A monorepo's tsconfig often extends a workspace package that is not installed here, or
		// one the CLI cannot read. Path aliases are then unknown: load the file without them, and
		// say so if that fails too.
		if (!(error instanceof Error) || !/tsconfig|\.json' not found|extends/iu.test(error.message))
			throw error;
		try {
			return await createJiti(file, { interopDefault: false, tsconfigPaths: false }).import(file);
		} catch (again) {
			throw new Error(
				`${path} could not be loaded: its tsconfig could not be read (${error.message}), and without its path aliases: ${again instanceof Error ? again.message : String(again)}. Import with relative paths in the config, or put the config where the tsconfig's "extends" can be found.`,
				{ cause: again },
			);
		}
	}
}
