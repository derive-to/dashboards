import { createDashboardsClient, type DashboardsClient } from "@derive-to/dashboards-react";
import { chartElement, jsonOf, type Page, partOf, whenParsed } from "./chart-element";
import { CHART, isStoredAnswers, localeOf, PART, VALUE } from "./format";
import { PAGE_CSS } from "./styles";
import { valueTitle } from "./value-title";
import { ENGLISH_PAGE, type PageWords } from "./words";

export type DataPageOptions = {
	/** Stylesheets to add before the page's own rules: the kit's theme and the charts' sheet. */
	css?: readonly string[];
	/** Words to use instead of the page's English ones; any subset. */
	words?: Partial<PageWords>;
};

/**
 * A client whose every request is refused before it leaves: a data page draws from the answers
 * stored in it and makes no request, ever. Nothing a page draws asks; were something to, it
 * would say so in its tile rather than reach the network.
 */
const noRequests = (): DashboardsClient =>
	createDashboardsClient({
		fetch: () =>
			Promise.reject(new Error("A data page makes no requests: its answers are stored in it.")),
	});

/** `<dd-value>`: keeps the text the filling step wrote, and says its dates and when it was fetched. */
function valueElement(page: Page) {
	return class DataValue extends HTMLElement {
		connectedCallback() {
			whenParsed(() => {
				const stored = jsonOf(partOf(this, PART.answer));
				const main = isStoredAnswers(stored) ? stored["main"] : undefined;
				const lang = localeOf(document.documentElement.lang);
				const title = main === undefined ? undefined : valueTitle(main, lang, page.words);
				if (title !== undefined) this.title = title;
			});
		}
	};
}

/** Adds the page's stylesheets once, at the end of its head. */
function addStyles(sheets: readonly string[]): void {
	if (document.querySelector(`style[data-dd="styles"]`) !== null) return;
	const style = document.createElement("style");
	style.dataset["dd"] = "styles";
	style.textContent = sheets.join("\n");
	document.head.append(style);
}

/**
 * A page follows its reader's light or dark unless it pins one: `data-theme` on `<html>`, or
 * the `dark` class the kit's theme reads too.
 */
function followSystem(root: HTMLElement): void {
	if (root.dataset["theme"] === undefined && !root.classList.contains("dark"))
		root.dataset["theme"] = "system";
}

/** Printed, every "How this was worked out" is open; closed again after. */
function openForPrint(): void {
	let opened: HTMLDetailsElement[] = [];
	window.addEventListener("beforeprint", () => {
		opened = [
			...document.querySelectorAll<HTMLDetailsElement>(`details[data-dd="working"]:not([open])`),
		];
		for (const details of opened) details.open = true;
	});
	window.addEventListener("afterprint", () => {
		for (const details of opened) details.open = false;
		opened = [];
	});
}

/**
 * Defines `<dd-chart>` and `<dd-value>`, which upgrades those in the page and any added later,
 * and adds the page's styles. Safe to call more than once: what is defined stays.
 */
export function defineDataPage(options: DataPageOptions = {}): void {
	if (customElements.get(CHART) !== undefined) return;
	const page: Page = { words: { ...ENGLISH_PAGE, ...options.words }, client: noRequests() };
	addStyles([...(options.css ?? []), PAGE_CSS]);
	followSystem(document.documentElement);
	openForPrint();
	customElements.define(CHART, chartElement(page));
	customElements.define(VALUE, valueElement(page));
}
