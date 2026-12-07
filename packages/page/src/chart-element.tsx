import type { DashboardsClient } from "@derive-to/dashboards-react";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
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

/** `<dd-chart>`: draws its widget from its stored answer, beside the fallback it then hides. */
export function chartElement(page: Page) {
	return class DataChart extends HTMLElement {
		#root: Root | undefined;
		#host: HTMLElement | undefined;

		connectedCallback() {
			whenParsed(() => {
				this.#draw();
			});
		}

		disconnectedCallback() {
			// Moved, not removed, when it is back in the page by the next microtask.
			queueMicrotask(() => {
				if (this.isConnected) return;
				this.#root?.unmount();
				this.#host?.remove();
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
			flushSync(() => {
				root.render(view);
			});
			const fallback = partOf(this, PART.fallback);
			if (fallback !== undefined) fallback.hidden = drawn;
		}
	};
}
