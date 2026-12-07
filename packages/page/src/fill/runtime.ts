import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PART } from "../format";
import { RUNTIME_SRC, type Runtime } from "./html";
import type { Edit } from "./splice";
import { escapeAttribute } from "./write";

/** Where a page loads its script from: a CDN, by the exact version that filled it, or inline. */
export type RuntimeMode = "cdn" | "inline";

/** What the filling step reads of the library itself: its version, and the page script. */
export type Library = { version: () => Promise<string>; script: () => Promise<string> };

/** The CDN's address of the page script, pinned to one version. */
const cdnSrc = (version: string) =>
	`https://cdn.jsdelivr.net/npm/derive-dashboards@${version}/dist/page/page.global.js`;

/** The page script as a tag: from the CDN, or the whole script inside the page. */
function tagOf(mode: RuntimeMode, version: string, script: string): string {
	if (mode === "cdn") return `<script src="${escapeAttribute(cdnSrc(version))}" defer></script>`;
	// A data URL keeps the script whole: no `</script>` or `<!--` in it can end the element.
	const data = `data:text/javascript;base64,${Buffer.from(script).toString("base64")}`;
	return `<script data-dd="${PART.runtime}" src="${data}" defer></script>`;
}

/**
 * The one edit to the page's runtime script: none there, a new tag where `PageMap.runtimeAt`
 * says; a CDN tag kept with its attributes and only its version changed, so the page draws its
 * answers with the version that read them; any other, replaced by the tag asked for.
 */
export function runtimeEdit(
	runtime: Runtime | undefined,
	at: number,
	wanted: { mode: RuntimeMode; version: string; script: string },
): Edit {
	const { mode, version, script } = wanted;
	if (runtime === undefined)
		return { span: { start: at, end: at }, text: tagOf(mode, version, script) };
	const src = runtime.src;
	if (mode === "cdn" && src !== undefined && RUNTIME_SRC.test(src.value)) {
		const next = src.value.replace(/derive-dashboards@[^/]+/u, `derive-dashboards@${version}`);
		return { span: src.span, text: `src="${escapeAttribute(next)}"` };
	}
	return { span: runtime.span, text: tagOf(mode, version, script) };
}

const resolved = (specifier: string) => fileURLToPath(import.meta.resolve(specifier));

/** The library doing the filling: its own version, and its page script, read when asked. */
export const LIBRARY: Library = {
	version: async () => {
		const manifest: unknown = JSON.parse(
			await readFile(resolved("derive-dashboards/package.json"), "utf8"),
		);
		const version =
			typeof manifest === "object" && manifest !== null && "version" in manifest
				? manifest.version
				: undefined;
		if (typeof version !== "string") throw new TypeError("derive-dashboards has no version.");
		return version;
	},
	script: () => readFile(resolved("derive-dashboards/page/page.global.js"), "utf8"),
};
