import type { DashboardsClient } from "@derive-to/dashboards-react";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { DrawnBoundary } from "./drawn-boundary";
import {
	CHART,
	isStoredAnswers,
	isWidget,
	localeOf,
	PART,
	type StoredAnswers,
	widgetOf,
	workingOf,
} from "./format";
import type { Live } from "./live";
import { PageChart, Unreadable } from "./PageChart";
import type { PageWords } from "./words";

/**
 * What every element of one page shares: its words, the client that is never asked, and, on a
 * live page, how an element with no answer of its own asks its host for one.
 */
export type Page = { words: PageWords; client: DashboardsClient; live?: Live };

/** A live chart's answer so far: what its host answered, or that it is still asked for. */
type Asked = { answers: StoredAnswers | undefined; asking: boolean };

const NOT_ASKED: Asked = { answers: undefined, asking: false };

/** An element's own part by its `data-dd`: its widget, answer or fallback. */
export function partOf(element: Element, part: string): HTMLElement | undefined {
	for (const child of element.children)
		if (child instanceof HTMLElement && child.dataset["dd"] === part) return child;
	return undefined;
}

/** What a part holds, read as JSON; `null` for a part that is there and does not read. */
export function jsonOf(part: HTMLElement | undefined): unknown {
	if (part === undefined) return undefined;
	try {
		return JSON.parse(part.textContent);
	} catch {
		return null;
	}
}

/** Runs once the document is parsed, so an element's parts are all there to read. */
export function whenParsed(run: () => void): void {
	if (document.readyState === "loading")
		document.addEventListener("DOMContentLoaded", run, { once: true });
	else run();
}

/** What a chart element draws, and whether that hides its fallback (a chart drawn from an answer). */
function chartView(
	element: HTMLElement,
	page: Page,
	asked: Asked,
): { view: ReactNode; drawn: boolean } {
	const widget = widgetOf(jsonOf(partOf(element, PART.widget)));
	const answer = partOf(element, PART.answer);
	const stored = jsonOf(answer);
	if (widget === undefined || (answer !== undefined && !isStoredAnswers(stored)))
		return { view: <Unreadable words={page.words} />, drawn: false };
	const height = element.getAttribute("height");
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- read just above by isStoredAnswers
	const answers = (stored as StoredAnswers | undefined) ?? asked.answers;
	const view = (
		<PageChart
			id={element.id}
			widget={widget}
			stored={answers}
			asking={asked.asking}
			working={workingOf(element.getAttribute("working"))}
			height={height === null || height === "" ? undefined : height}
			locale={localeOf(document.documentElement.lang)}
			words={page.words}
			client={page.client}
		/>
	);
	// An answer script with no answer for the chart draws nothing: the fallback stays in view.
	return { view, drawn: answers?.["main"] !== undefined };
}

/** Whether a change to an element's children gave it, or took from it, its widget or its answer. */
export const partsChanged = (records: readonly MutationRecord[]) =>
	records.some((record) =>
		[...record.addedNodes, ...record.removedNodes].some(
			(node) =>
				node instanceof HTMLElement &&
				(node.dataset["dd"] === PART.widget || node.dataset["dd"] === PART.answer),
		),
	);

/**
 * `<dd-chart>`: draws its widget from its stored answer, beside the fallback it then hides. A
 * page built by script may put the element in first and give it its widget and its answer
 * after, or give it a newer answer: it draws again whenever either part changes. On a live
 * page, one with a widget and no answer asks its host for the answer, once for that widget,
 * and draws a tile loading until it comes.
 */
export function chartElement(page: Page) {
	return class DataChart extends HTMLElement {
		#root: Root | undefined;
		#host: HTMLElement | undefined;
		#parts: MutationObserver | undefined;
		/** How many times it has drawn: each drawing is a new one, so one that threw is not kept. */
		#draws = 0;
		/** The widget, as written, that its host was last asked about, and what came back. */
		#askedFor: string | undefined;
		#answered: StoredAnswers | undefined;
		/** How many questions it has asked: an answer to an earlier one is never drawn. */
		#turn = 0;

		connectedCallback() {
			whenParsed(() => {
				if (!this.isConnected) return;
				this.#draw();
				this.#parts ??= new MutationObserver((records) => {
					if (partsChanged(records)) this.#draw();
				});
				this.#parts.observe(this, { childList: true });
			});
		}

		disconnectedCallback() {
			// Moved, not removed, when it is back in the page by the next microtask.
			queueMicrotask(() => {
				if (this.isConnected) return;
				this.#parts?.disconnect();
				this.#root?.unmount();
				this.#host?.remove();
				this.#parts = undefined;
				this.#root = undefined;
				this.#host = undefined;
			});
		}

		/**
		 * On a live page, what its host answered for the widget it holds now; asked for once,
		 * when it is first drawn with that widget and no answer of its own.
		 */
		#asked(): Asked {
			const part = partOf(this, PART.widget);
			const widget = jsonOf(part);
			if (page.live === undefined) return NOT_ASKED;
			if (partOf(this, PART.answer) !== undefined || !isWidget(widget)) {
				// Its host's answer is waited for no longer, and one it gave is forgotten: taken
				// away again, the chart's own answer leaves a question to ask anew.
				this.#askedFor = undefined;
				this.#answered = undefined;
				this.#turn += 1;
				return NOT_ASKED;
			}
			const written = part?.textContent ?? "";
			if (this.#askedFor !== written) {
				this.#askedFor = written;
				this.#answered = undefined;
				this.#turn += 1;
				void this.#ask(page.live, this.#turn, widget);
			}
			return { answers: this.#answered, asking: this.#answered === undefined };
		}

		/** Asks its host about a widget, and draws the answer if no later question has been asked. */
		async #ask(live: Live, turn: number, widget: unknown) {
			const { answers } = await live.ask({ id: this.id, tag: CHART, widget }, this);
			if (this.#turn !== turn) return;
			this.#answered = answers;
			this.#draw();
		}

		#draw() {
			if (!this.isConnected) return;
			const { view, drawn } = chartView(this, page, this.#asked());
			if (this.#host === undefined) {
				this.#host = document.createElement("div");
				this.#host.dataset["dd"] = "drawn";
				this.append(this.#host);
			}
			const root = this.#root ?? createRoot(this.#host);
			this.#root = root;
			this.#draws += 1;
			// A chart that throws while it draws (an answer edited by hand into something a tile
			// cannot read) says it could not be read, and its fallback stays in view.
			let threw = false;
			const shown = (
				<DrawnBoundary
					key={this.#draws}
					instead={<Unreadable words={page.words} />}
					onThrow={() => {
						threw = true;
						this.#show(false);
					}}
				>
					{view}
				</DrawnBoundary>
			);
			flushSync(() => {
				root.render(shown);
			});
			this.#show(drawn && !threw);
		}

		/** The fallback is hidden while the chart is drawn in its place, and in view otherwise. */
		#show(drawn: boolean) {
			const fallback = partOf(this, PART.fallback);
			if (fallback !== undefined) fallback.hidden = drawn;
		}
	};
}
