import { formatCell } from "@derive-to/dashboards-react/write";
import {
	type AskedElement,
	isPageAnswer,
	isRecord,
	localeOf,
	type PageAnswer,
	type PageQuestions,
} from "./format";
import type { PageWords } from "./words";

// A live page: one whose elements hold no answers and ask their host for them as the page
// opens. The page still talks to no endpoint. It calls the one function its host gave it, and
// what that reaches is the host's to say: a tool in a sandboxed frame, a route of its own.

/**
 * What an element of a live page asks through: its answer comes back, or why none did. `by` is
 * whoever asks (the element itself): asking again before the call is sent changes its question.
 */
export type Live = { ask: (element: AskedElement, by: object) => Promise<PageAnswer> };

/** How a host answers, as the page calls it: what comes back is read, never trusted. */
type Answerer = (questions: PageQuestions) => unknown;

/** What a number that did not come is written as: the kit's mark for none, never a gap. */
export const NO_VALUE = formatCell(null);

/** Why no answer came, as the answer an element draws: its tile says the message. */
function unanswered(
	error: { code: string; message: string },
	tag: AskedElement["tag"],
): PageAnswer {
	const main = { error, filledAt: new Date().toISOString(), endpoint: "" };
	return tag === "dd-value" ? { answers: { main }, text: NO_VALUE } : { answers: { main } };
}

const said = (problem: unknown) => (problem instanceof Error ? problem.message : String(problem));

/** An element's own answer among what a host sent back, where it sent one. */
const ownOf = (answers: unknown, id: string): unknown =>
	isRecord(answers) && Object.hasOwn(answers, id) ? answers[id] : undefined;

/** Whether what a host sent for an element is its answer: one with the main part every element draws. */
const isAnswer = (own: unknown): own is PageAnswer =>
	isPageAnswer(own) && own.answers["main"] !== undefined;

/**
 * Every element that asks in the same task is asked for in one call, sent when the task is
 * over: a page's elements all ask as it finishes being parsed, each from its own listener and
 * so a microtask apart, and a page is one call. An element is never left waiting: a call that
 * fails, or an answer that is not one, comes back as that element's refusal.
 */
export function liveOf(answer: Answerer, words: Pick<PageWords, "noAnswer" | "sharedId">): Live {
	type Waiting = { element: AskedElement; by: object; settle: ((answer: PageAnswer) => void)[] };
	let waiting: Waiting[] = [];
	const send = async () => {
		const asked = waiting;
		waiting = [];
		const lang = localeOf(document.documentElement.lang);
		const questions = {
			...(lang === undefined ? {} : { lang }),
			elements: asked.map((a) => a.element),
		};
		let answers: unknown;
		let failed: string | undefined;
		try {
			answers = await answer(questions);
		} catch (problem) {
			failed = said(problem);
		}
		const none = { code: "ASK_FAILED", message: failed ?? words.noAnswer };
		for (const { element, settle } of asked) {
			const own = ownOf(answers, element.id);
			const theirs = isAnswer(own) ? own : unanswered(none, element.tag);
			for (const each of settle) each(theirs);
		}
	};
	return {
		ask: (element, by) =>
			new Promise((settle) => {
				// Its own question, changed before the call was sent: the call carries the last one.
				const mine = waiting.find((w) => w.by === by);
				if (mine !== undefined) {
					mine.element = element;
					mine.settle.push(settle);
					return;
				}
				// An id is answered once: a second element that has it is told so, never handed the
				// answer to the first one's question. No id at all is not an id shared.
				if (element.id !== "" && waiting.some((w) => w.element.id === element.id)) {
					settle(unanswered({ code: "ID_DUPLICATE", message: words.sharedId }, element.tag));
					return;
				}
				waiting.push({ element, by, settle: [settle] });
				if (waiting.length === 1) setTimeout(() => void send(), 0);
			}),
	};
}
