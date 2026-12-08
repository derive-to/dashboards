import type { QueryAnswer, ResultColumn, ResultRows, Widget } from "@derive-to/dashboards-core";
import { ENGLISH, formatCell, headlineText } from "@derive-to/dashboards-react/write";
import { isRefused, PART, type StoredAnswer, type StoredAnswers, scriptJson } from "../format";
import { ENGLISH_PAGE } from "../words";

// What the filling step writes inside an element: the answer script, the fallback (a figure a
// reader with scripts off, a search index, a PDF and a diff all see) and a value's text. Every
// number is written by the kit's own writers, as the tile writes it; they are read without the
// kit's components, so filling a page needs no React installed.

/** The rows a fallback lists before it counts the rest. */
const FALLBACK_ROWS = 50;

/** Text for inside an element: nothing in it reads as markup. */
const escapeText = (text: string) =>
	text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** Text for inside a double-quoted attribute. */
export const escapeAttribute = (text: string) => escapeText(text).replaceAll('"', "&quot;");

/** An element's answer script. */
export const answerScript = (stored: StoredAnswers) =>
	`<script type="application/json" data-dd="${PART.answer}">${scriptJson(stored)}</script>`;

/** How a page writes its numbers: in its language, and an answer's cells in its zone. */
export type Writing = { locale: string | undefined };

function cellsRow(tag: "th" | "td", cells: readonly string[]): string {
	return `<tr>${cells.map((c) => `<${tag}>${escapeText(c)}</${tag}>`).join("")}</tr>`;
}

/** An answer's rows as a plain table, each cell as the tile writes it; the rest counted. */
function table(answer: QueryAnswer, writing: Writing): string {
	const format = {
		locale: writing.locale,
		messages: ENGLISH,
		timeZone: answer.receipt.calendar.timezone,
	};
	const columns: readonly ResultColumn[] = answer.columns;
	const rows: ResultRows = answer.rows;
	const head = cellsRow(
		"th",
		columns.map((c) => c.label),
	);
	const body = rows.slice(0, FALLBACK_ROWS).map((row) =>
		cellsRow(
			"td",
			columns.map((c, i) => formatCell(row[i] ?? null, c, format)),
		),
	);
	const more = rows.length - FALLBACK_ROWS;
	const rest = more > 0 ? `\n<p>${escapeText(ENGLISH_PAGE.moreRows(more))}</p>` : "";
	return `<table>\n<thead>${head}</thead>\n<tbody>\n${body.join("\n")}\n</tbody>\n</table>${rest}`;
}

/** What a fallback says in a table's place: the refusal, no access, or no rows. */
function said(stored: StoredAnswer): string | undefined {
	if (isRefused(stored)) return stored.error.message;
	if (stored.unreadable === true) return ENGLISH.noAccess;
	return stored.rows.length === 0 ? ENGLISH.noData : undefined;
}

/** A chart's fallback: its title as the caption, and its main answer as a plain table. */
export function fallback(widget: Widget, stored: StoredAnswer, writing: Writing): string {
	const caption = `<figcaption>${escapeText(widget.title)}</figcaption>`;
	const instead = said(stored);
	const content =
		instead !== undefined || isRefused(stored)
			? `<p>${escapeText(instead ?? "")}</p>`
			: table(stored, writing);
	return `<figure data-dd="${PART.fallback}">\n${caption}\n${content}\n</figure>`;
}

/** What a value says when it has no number: the tile's dash. */
export const NO_VALUE = formatCell(null);

/** A value's words: the number tile's headline, written by the tile's own writer; a dash for none. */
export function valueWords(widget: Widget, stored: StoredAnswer, writing: Writing): string {
	if (isRefused(stored) || stored.unreadable === true) return NO_VALUE;
	const answer = { ...stored, widgetId: "value" };
	const written = headlineText({
		answer,
		widget,
		messages: ENGLISH,
		timeZone: stored.receipt.calendar.timezone,
		...(writing.locale === undefined ? {} : { locale: writing.locale }),
	});
	return written ?? NO_VALUE;
}

/** A value's text as the filling step writes it into the page: its words, with nothing that reads as markup. */
export const valueText = (widget: Widget, stored: StoredAnswer, writing: Writing): string =>
	escapeText(valueWords(widget, stored, writing));
