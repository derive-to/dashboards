import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PART } from "../format";
import { RUNTIME_SRC, type Runtime } from "./html";
import type { PageIssue } from "./issues";
import type { Edit } from "./splice";
import { escapeAttribute } from "./write";

/**
 * Where a page loads its script from: a CDN, by the exact version that filled it; inline; or
 * `none`, where whatever serves the page loads the script (an open-artifact component pack).
 */
export type RuntimeMode = "cdn" | "inline" | "none";

/** What the filling step reads of the library itself: its version, and the page script. */
export type Library = { version: () => Promise<string>; script: () => Promise<string> };

/** The page script's file in this package, as built. */
const SCRIPT = "derive-dashboards/page/page.global.js";

/** The CDN's address of the page script, pinned to one version. */
const cdnSrc = (version: string) =>
	`https://cdn.jsdelivr.net/npm/derive-dashboards@${version}/dist/page/page.global.js`;

/** The page script as a tag: from the CDN, or the whole script inside the page. */
function tagOf(mode: "cdn" | "inline", version: string, script: string): string {
	if (mode === "cdn") return `<script src="${escapeAttribute(cdnSrc(version))}" defer></script>`;
	// A data URL keeps the script whole: no `</script>` or `<!--` in it can end the element.
	const data = `data:text/javascript;base64,${Buffer.from(script).toString("base64")}`;
	return `<script data-dd="${PART.runtime}" src="${data}" defer></script>`;
}

/** The package in a runtime address, and the version where it names one: `derive-dashboards@X.Y.Z`. */
const PINNED = /derive-dashboards(?:@([^/]+))?(?=\/dist\/page\/)/u;

/**
 * The page's runtime script as it stands, where the filling step leaves it alone: a tag with
 * an `integrity` hash at another version than the one filling, or at none by name. The hash
 * is of one version's bytes, so moving the tag would have a browser refuse the script, and
 * writing another tag would drop a check its author asked for. It is kept, and said.
 */
export function runtimeKept(
	runtime: Runtime | undefined,
	wanted: { mode: RuntimeMode; version: string },
): PageIssue[] {
	const has = pinnedAt(runtime);
	if (wanted.mode !== "cdn" || has === undefined || has === wanted.version) return [];
	const stays = has === "" ? "as written, naming no version" : `at ${has}`;
	return [
		{
			id: "page",
			path: [],
			code: "RUNTIME_PINNED",
			message: `The page script tag has an integrity hash, so it stays ${stays}; the answers were read by ${wanted.version}. To move it, change its version and its hash together.`,
			severity: "warning",
		},
	];
}

/**
 * The version a runtime tag with an `integrity` hash is at, `""` where its address names none;
 * none for a tag without a hash.
 */
function pinnedAt(runtime: Runtime | undefined): string | undefined {
	const src = runtime?.src?.value;
	if (runtime?.integrity !== true || src === undefined || !RUNTIME_SRC.test(src)) return undefined;
	return PINNED.exec(src)?.[1] ?? "";
}

/**
 * The edits to the page's runtime script, one or none: none there, a new tag where
 * `PageMap.runtimeAt` says; a CDN tag kept with its attributes and only its version changed, so
 * the page draws its answers with the version that read them; one kept as it stands
 * (`runtimeKept`), no edit; any other, replaced by the tag asked for. Asked for none, the page
 * is left with no tag: one that is there is taken out.
 */
export function runtimeEdits(
	runtime: Runtime | undefined,
	at: number,
	wanted: { mode: RuntimeMode; version: string; script: string },
): Edit[] {
	const { mode, version, script } = wanted;
	if (mode === "none") return runtime === undefined ? [] : [{ span: runtime.span, text: "" }];
	if (runtime === undefined)
		return [{ span: { start: at, end: at }, text: tagOf(mode, version, script) }];
	if (runtimeKept(runtime, wanted).length > 0) return [];
	const src = runtime.src;
	if (mode === "cdn" && src !== undefined && RUNTIME_SRC.test(src.value)) {
		const next = src.value.replace(PINNED, `derive-dashboards@${version}`);
		return [{ span: src.span, text: `src="${escapeAttribute(next)}"` }];
	}
	return [{ span: runtime.span, text: tagOf(mode, version, script) }];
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
	script: () => readFile(resolved(SCRIPT), "utf8"),
};

/** The page script, read at once: for a server's set-up, which is not a place to wait. */
export const pageScript = (): string => readFileSync(resolved(SCRIPT), "utf8");
