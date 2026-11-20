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
