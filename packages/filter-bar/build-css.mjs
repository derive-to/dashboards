// Compiles the bar's Tailwind classes into dist/filter-bar.css, then scopes it: every selector
// gains :is(.dd-fb, .dd-fb *) (before any pseudo-element), root selectors become .dd-fb, and
// cascade layers are dropped so a host's unlayered styles cannot outrank the bar. The bar's root
// and each of its popovers carry the dd-fb class.
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import postcss from "postcss";

const here = import.meta.dirname;
const out = join(here, "dist/filter-bar.css");
execFileSync(join(here, "node_modules/.bin/tailwindcss"), ["-i", "src/filter-bar.css", "-o", out], {
	cwd: here,
	stdio: "inherit",
});

// :is() counts as a class, so a scoped rule outranks a host element or single-class rule in any
// stylesheet order, while scoped utilities still outrank the scoped reset.
const SCOPE = ":is(.dd-fb, .dd-fb *)";
const ROOTS = new Set([":root", ":host", "html", "body"]);

function scope(selector) {
	const s = selector.trim();
	if (ROOTS.has(s) || s.startsWith(":root") || s.startsWith(":host") || s.startsWith("html"))
		return ".dd-fb";
	const pseudo = s.search(/::(?![^(]*\))/u);
	return pseudo === -1 ? `${s}${SCOPE}` : `${s.slice(0, pseudo)}${SCOPE}${s.slice(pseudo)}`;
}

const root = postcss.parse(await readFile(out, "utf8"));
root.walkAtRules("layer", (rule) => {
	if (rule.nodes === undefined) rule.remove();
	else rule.replaceWith(rule.nodes);
});
root.walkRules((rule) => {
	if (rule.parent?.type === "atrule" && /keyframes$/u.test(rule.parent.name)) return;
	rule.selectors = [...new Set(rule.selectors.map(scope))];
});
await writeFile(
	out,
	`/* derive-dashboards filter bar: scoped to .dd-fb; needs derive-dashboards/react/theme.css. */\n${root.toString()}`,
);
