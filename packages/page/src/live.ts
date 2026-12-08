import {
	type AskedElement,
	isPageAnswer,
	isRecord,
	localeOf,
	type PageAnswer,
	type PageQuestions,
} from "./format";

// A live page: one whose elements hold no answers and ask their host for them as the page
// opens. The page still talks to no endpoint. It calls the one function its host gave it, and
// what that reaches is the host's to say: a tool in a sandboxed frame, a route of its own.

/** What an element of a live page asks through: its answer comes back, or why none did. */
export type Live = { ask: (element: AskedElement) => Promise<PageAnswer> };

/** How a host answers, as the page calls it: what comes back is read, never trusted. */
type Answerer = (questions: PageQuestions) => unknown;

/** Why no answer came, as the answer an element draws: its tile says the message. */
function unanswered(message: string, tag: AskedElement["tag"]): PageAnswer {
	const main = {
		error: { code: "ASK_FAILED", message },
		filledAt: new Date().toISOString(),
		endpoint: "",
	};
	return tag === "dd-value" ? { answers: { main }, text: "" } : { answers: { main } };
}

const said = (problem: unknown) => (problem instanceof Error ? problem.message : String(problem));

/**
 * Every element that asks in the same task is asked for in one call, sent when the task is
 * over: a page's elements all ask as it finishes being parsed, each from its own listener and
 * so a microtask apart, and a page is one call. An element is never left waiting: a call that
 * fails, or an answer that is not one, comes back as that element's refusal.
 */
export function liveOf(answer: Answerer, noAnswer: string): Live {
	type Waiting = { element: AskedElement; settle: (answer: PageAnswer) => void };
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
		for (const { element, settle } of asked) {
			const own = isRecord(answers) ? answers[element.id] : undefined;
			settle(isPageAnswer(own) ? own : unanswered(failed ?? noAnswer, element.tag));
		}
	};
	return {
		ask: (element) =>
			new Promise((settle) => {
				waiting.push({ element, settle });
				if (waiting.length === 1) setTimeout(() => void send(), 0);
			}),
	};
}
