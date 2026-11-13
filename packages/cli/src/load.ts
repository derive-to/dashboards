import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createJiti } from "jiti";

/**
 * Loads a TypeScript or JavaScript module of the host's the way their app would: imports without
 * an extension, enums, and the path aliases of the nearest tsconfig, on any Node the CLI runs on.
 * A missing file says where it looked and what to make.
 */
export function loadModule(cwd: string, path: string, hint: string): Promise<unknown> {
	const file = resolve(cwd, path);
	if (!existsSync(file)) return Promise.reject(new Error(`There is no ${path} in ${cwd}. ${hint}`));
	const jiti = createJiti(file, { interopDefault: false, tsconfigPaths: true });
	return jiti.import(file);
}
