import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { DashAdapter, IntrospectingConnection, Model } from "@derive-to/dashboards-core";
import type { CustomSource } from "@derive-to/dashboards-core/engine";
import { loadModule } from "./load";

/**
 * What the CLI reads from `derive-dashboards.config.ts`: the connection `init` and `check`
 * introspect, the store `create-tables` makes tables in, and the model `check` proves.
 */
export type CliConfig = {
	/** The database every source of the model reads, when there is one. */
	connection?: IntrospectingConnection;
	/**
	 * Each connection by the id sources name in `in`, when the model reads more than one. A
	 * custom source (one that cannot be introspected) is skipped by `check`; `check
	 * --conformance` checks it.
	 */
	connections?: Readonly<Record<string, IntrospectingConnection | CustomSource>>;
	database?: DashAdapter;
	model?: Model;
	/** Closes connections when a command is done. */
	close?: () => void | Promise<void>;
};

export function defineConfig(config: CliConfig): CliConfig {
	return config;
}

const isConfig = (value: unknown): value is CliConfig =>
	typeof value === "object" && value !== null;

/** Loads the config module; its default export is the config. */
export async function loadConfig(
	cwd: string,
	path = "derive-dashboards.config.ts",
): Promise<CliConfig> {
	const module = await loadModule(
		cwd,
		path,
		"Make one that default-exports defineConfig({ ... }); see docs/cli.md.",
	);
	const config = isConfig(module) && "default" in module ? module.default : undefined;
	if (!isConfig(config)) throw new Error(`${path} must export its config as the default export.`);
	return config;
}

/** The commands that read no config. */
const NO_CONFIG = new Set(["add", "doctor", "page"]);

/**
 * The config a command reads: none for generating files or checking a custom source; for an
 * import, the config when there is one (its connection gives exact storage), else none.
 */
export function configFor(
	command: string | undefined,
	flags: { diff?: boolean; conformance?: string; from?: string; config?: string },
	cwd: string,
): Promise<CliConfig> {
	if (
		NO_CONFIG.has(command ?? "") ||
		(command === "generate" && flags.diff !== true) ||
		flags.conformance !== undefined
	)
		return Promise.resolve({});
	const optional = command === "init" && flags.from !== undefined;
	if (optional && !existsSync(resolve(cwd, flags.config ?? "derive-dashboards.config.ts")))
		return Promise.resolve({});
	return loadConfig(cwd, flags.config);
}
