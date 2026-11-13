import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { DashAdapter, IntrospectingConnection, Model } from "@derive-dashboards/core";

/**
 * What the CLI reads from `derive-dashboards.config.ts`: the connection `init` and `check`
 * introspect, the store `create-tables` makes tables in, and the model `check` proves.
 */
export type CliConfig = {
	connection?: IntrospectingConnection;
	database?: DashAdapter;
	model?: Model;
	/** Closes connections when a command is done. */
	close?: () => Promise<void>;
};

export function defineConfig(config: CliConfig): CliConfig {
	return config;
}

const isConfig = (value: unknown): value is CliConfig =>
	typeof value === "object" && value !== null;

/** Loads the config module (TypeScript runs on Node 22.18 and later); its default export is the config. */
export async function loadConfig(
	cwd: string,
	path = "derive-dashboards.config.ts",
): Promise<CliConfig> {
	const url = pathToFileURL(resolve(cwd, path)).href;
	const module: unknown = await import(url);
	const config = isConfig(module) && "default" in module ? module.default : undefined;
	if (!isConfig(config)) throw new Error(`${path} must export its config as the default export.`);
	return config;
}
