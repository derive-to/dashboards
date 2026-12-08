import { createDashboardsClient, type DashboardsClient } from "@derive-to/dashboards-react";
import { chartElement, jsonOf, type Page, partOf, partsChanged, whenParsed } from "./chart-element";
import {
	type AnswerPage,
	CHART,
	isStoredAnswers,
	isWidget,
	localeOf,
	PART,
	type PageAnswer,
	type StoredAnswers,
	VALUE,
} from "./format";
import { type Live, liveOf, NO_VALUE } from "./live";
import { PAGE_CSS } from "./styles";
import { unsaid, valueTitle } from "./value-title";
import { ENGLISH_PAGE, type PageWords } from "./words";

export type DataPageOptions = {
	/** Stylesheets to add before the page's own rules: the kit's theme and the charts' sheet. */
	css?: readonly string[];
	/** Words to use instead of the page's English ones; any subset. */
	words?: Partial<PageWords>;
	/**
	 * Makes the page live: an element that holds a widget and no answer asks for its answer
	 * through this, as the page opens, and draws what comes back. Every element that asks is in
	 * one call. Whatever serves the page answers as whoever is reading it (`answerPage` from
	 * `derive-dashboards/page/fill`). Without it, such an element says it has no data yet. An
	 * element that holds its answer never asks.
	 */
	live?: AnswerPage;
};

/**
 * A client whose every request is refused before it leaves: a data page draws from the answers
 * stored in it and makes no request, ever. Nothing a page draws asks; were something to, it
 * would say so in its tile rather than reach the network. A live page's answers come through
 * the one function its host gave it (`live`), never through this.
 */
const noRequests = (): DashboardsClient =>
	createDashboardsClient({
		fetch: () =>
			Promise.reject(new Error("A data page makes no requests: its answers are stored in it.")),
	});

/**
 * `<dd-value>`: keeps the text the filling step wrote, and says its dates and when it was
 * fetched. On a live page, one with a widget and no answer asks its host for the answer, once
 * for that widget. A page built by script may give the element its parts after it is in the
 * page: it reads them again whenever its widget or its answer is added or replaced.
 */
function valueElement(page: Page) {
	return class DataValue extends HTMLElement {
		#parts: MutationObserver | undefined;
		/** The widget, as written, that its host was last asked about. */
		#askedFor: string | undefined;
		/** How many times its question has changed: an answer to an earlier one is never written. */
		#turn = 0;

		connectedCallback() {
			whenParsed(() => {
				if (!this.isConnected) return;
				this.#read();
				this.#parts ??= new MutationObserver((records) => {
					if (partsChanged(records)) this.#read();
				});
				this.#parts.observe(this, { childList: true });
			});
		}

		disconnectedCallback() {
			// Moved, not removed, when it is back in the page by the next microtask.
			queueMicrotask(() => {
				if (this.isConnected) return;
				this.#parts?.disconnect();
				this.#parts = undefined;
			});
		}

		/**
		 * Its stored answer said, where it holds one; asked for, on a live page, where it holds
		 * none. An answer of its own ends any wait for its host's: that one is then never written.
		 */
		#read() {
			const answer = partOf(this, PART.answer);
			if (answer === undefined) {
				if (page.live !== undefined) void this.#ask(page.live);
				return;
			}
			this.#settle();
			const stored = jsonOf(answer);
			if (isStoredAnswers(stored)) this.#say(stored);
		}

		/** Waits for no answer from its host: what was asked, if anything, is no longer its question. */
		#settle() {
			this.#askedFor = undefined;
			this.#turn += 1;
			this.removeAttribute("aria-busy");
		}

		/**
		 * Says, a pointer away, the dates its number covers and when it was fetched. For a number
		 * that did not come (refused, or not its reader's to see) it says why instead: a pointer
		 * away, and in words after the mark, which are read out, and in view where no pointer can
		 * be held over it. A filled value and a live one say it the same way.
		 */
		#say(stored: StoredAnswers) {
			partOf(this, PART.why)?.remove();
			const main = stored["main"];
			if (main === undefined) return;
			const reason = unsaid(main);
			const lang = localeOf(document.documentElement.lang);
			const title = reason ?? valueTitle(main, lang, page.words);
			if (title !== undefined) this.title = title;
			if (reason === undefined) return;
			const why = document.createElement("span");
			why.dataset["dd"] = PART.why;
			why.textContent = ` (${reason})`;
			this.append(why);
		}

		/**
		 * Asks its host for the answer to the widget it holds, once for that widget, and writes
		 * what comes back if nothing has changed its question since. While it waits it shows no
		 * number: what it held, an answer to the question before or its author's own text, is
		 * taken out, and its place in the sentence is kept by the page's mark for waiting.
		 * Its question can change: a widget given back after
		 * another is asked about again, and only that last answer is written. A widget that does
		 * not read asks nothing, and ends the wait for the one before it.
		 */
		async #ask(live: Live) {
			const part = partOf(this, PART.widget);
			const widget = jsonOf(part);
			if (part === undefined || !isWidget(widget)) {
				this.#settle();
				return;
			}
			const written = part.textContent;
			if (this.#askedFor === written) return;
			this.#askedFor = written;
			this.#turn += 1;
			const turn = this.#turn;
			this.#clear(part);
			this.setAttribute("aria-busy", "true");
			const answer = await live.ask({ id: this.id, tag: VALUE, widget }, this);
			if (this.#turn === turn) this.#write(part, answer);
		}

		/** Takes out all it holds but its widget, and what it said a pointer away. */
		#clear(part: HTMLElement) {
			const others = [...this.childNodes].filter((node) => node !== part);
			for (const node of others) node.remove();
			this.removeAttribute("title");
		}

		/**
		 * The text that came back, where the filling step would have written it: after the
		 * widget, in place of what was there. A refusal, or an answer its reader may not see,
		 * leaves the mark for no number, and says why (`#say`).
		 */
		#write(part: HTMLElement, { answers, text }: PageAnswer) {
			this.removeAttribute("aria-busy");
			this.#clear(part);
			this.append(text ?? NO_VALUE);
			this.#say(answers);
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
	const words = { ...ENGLISH_PAGE, ...options.words };
	const page: Page = {
		words,
		client: noRequests(),
		...(options.live === undefined ? {} : { live: liveOf(options.live, words) }),
	};
	addStyles([...(options.css ?? []), PAGE_CSS]);
	followSystem(document.documentElement);
	openForPrint();
	customElements.define(CHART, chartElement(page));
	customElements.define(VALUE, valueElement(page));
}
