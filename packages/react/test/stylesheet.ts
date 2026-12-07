import { readFileSync } from "node:fs";
import { join } from "node:path";

// The theme's stylesheet as tests read it. Tests run from the package folder, where it sits.

export const theme = readFileSync(join(process.cwd(), "theme.css"), "utf8");

/** The first top-level rule whose selector is exactly `selector`, with its declarations. */
export function rule(selector: string): string {
	// Every rule sits one tab in, inside `@layer derive-dashboards`.
	const at = theme.indexOf(`\n\t${selector} {`);
	return at === -1 ? "" : theme.slice(at, theme.indexOf("}", at));
}

/** The text of every `@media` block with this query. */
export const media = (query: string) =>
	theme
		.split(`@media ${query} {`)
		.slice(1)
		.map((block) => block.slice(0, block.indexOf("\n}")));

/** The text of every `@container dd-board` block with this query: what follows the board's width. */
export const board = (query: string) =>
	theme
		.split(`@container dd-board ${query} {`)
		.slice(1)
		.map((block) => block.slice(0, block.indexOf("\n\t}")));

/** One declaration of a stylesheet, with the selector of the rule it is in. */
export type Declared = { selector: string; property: string; value: string };

const COMMENT = /\/\*[\s\S]*?\*\//gu;
const oneLine = (text: string) => text.replaceAll(/\s+/gu, " ").trim();

/** The declarations in one stretch of text between braces, said of `selector`. */
function declarationsIn(text: string, selector: string): Declared[] {
	return text
		.split(";")
		.map((part) => part.split(":"))
		.filter((parts) => parts.length > 1)
		.map(([property, ...value]) => ({
			selector,
			property: oneLine(String(property)),
			value: oneLine(value.join(":")),
		}));
}

/**
 * Every declaration of a stylesheet, in order. A rule inside `@layer` or `@media` is read as a
 * rule; the at-rule itself declares nothing.
 */
export function declarations(sheet: string): Declared[] {
	const found: Declared[] = [];
	const open: string[] = [];
	let rest = sheet.replaceAll(COMMENT, "");
	while (rest.length > 0) {
		const at = rest.search(/[{}]/u);
		if (at === -1) break;
		const before = rest.slice(0, at);
		if (rest[at] === "{") {
			// What stands before a brace ends with the selector; anything before that was declared.
			const cut = before.lastIndexOf(";") + 1;
			found.push(...declarationsIn(before.slice(0, cut), open.at(-1) ?? ""));
			open.push(oneLine(before.slice(cut)));
		} else {
			found.push(...declarationsIn(before, open.at(-1) ?? ""));
			open.pop();
		}
		rest = rest.slice(at + 1);
	}
	return found.filter((d) => !d.selector.startsWith("@"));
}
