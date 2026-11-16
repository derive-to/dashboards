import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ComponentsJson, readJson } from "./json";

/** The cascade layer order a Tailwind app names once, so the theme sits above Tailwind's reset. */
export const LAYER_LINE = "@layer theme, base, derive-dashboards, components, utilities;";

/** The app's Tailwind stylesheet, from components.json (`tailwind.css`), when it has one. */
function stylesheetOf(cwd: string): string | undefined {
	try {
		const config = readJson(join(cwd, "components.json"), ComponentsJson);
		const css = config.tailwind?.css;
		return css !== undefined && existsSync(join(cwd, css)) ? css : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Whether a Tailwind app's stylesheet names the layer order with the theme between Tailwind's
 * reset and its utilities: undefined when the app has no Tailwind stylesheet to read.
 */
export function layerOrder(cwd: string): { file: string; ok: boolean } | undefined {
	const file = stylesheetOf(cwd);
	if (file === undefined) return undefined;
	const text = readFileSync(join(cwd, file), "utf8");
	if (!text.includes("tailwindcss")) return undefined;
	const order = /@layer\s+([\w\s,-]+);/u
		.exec(text)?.[1]
		?.split(",")
		.map((s) => s.trim());
	const at = (name: string) => order?.indexOf(name) ?? -1;
	const dd = at("derive-dashboards");
	return {
		file,
		ok: dd > at("base") && at("base") >= 0 && (at("utilities") < 0 || dd < at("utilities")),
	};
}
