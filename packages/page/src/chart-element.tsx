import type { DashboardsClient } from "@derive-to/dashboards-react";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { DrawnBoundary } from "./drawn-boundary";
import { isStoredAnswers, isWidget, localeOf, PART, type StoredAnswers, workingOf } from "./format";
import { PageChart, Unreadable } from "./PageChart";
import type { PageWords } from "./words";

/** What every element of one page shares: its words, and the client that is never asked. */
export type Page = { words: PageWords; client: DashboardsClient };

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
function chartView(element: HTMLElement, page: Page): { view: ReactNode; drawn: boolean } {
	const widget = jsonOf(partOf(element, PART.widget));
	const answer = partOf(element, PART.answer);
	const stored = jsonOf(answer);
	if (!isWidget(widget) || (answer !== undefined && !isStoredAnswers(stored)))
		return { view: <Unreadable words={page.words} />, drawn: false };
	const height = element.getAttribute("height");
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- read just above by isStoredAnswers
	const answers = stored as StoredAnswers | undefined;
	const view = (
		<PageChart
			id={element.id}
			widget={widget}
			stored={answers}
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
const partsChanged = (records: readonly MutationRecord[]) =>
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
 * after, or give it a newer answer: it draws again whenever either part changes.
 */
export function chartElement(page: Page) {
	return class DataChart extends HTMLElement {
		#root: Root | undefined;
		#host: HTMLElement | undefined;
		#parts: MutationObserver | undefined;
		/** How many times it has drawn: each drawing is a new one, so one that threw is not kept. */
		#draws = 0;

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

		#draw() {
			if (!this.isConnected) return;
			const { view, drawn } = chartView(this, page);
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
