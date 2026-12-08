import { afterEach, describe, expect, it, vi } from "vitest";
import { defineDataPage } from "../src/elements";
import { answerPage } from "../src/fill/answer";
import type { AnswerPage, PageQuestions } from "../src/format";
import { liveOf } from "../src/live";
import { ENGLISH_PAGE } from "../src/words";
import { BAR, chart, fakeAsk, fill, NUMBER, pageOf, value } from "./fixture";

// A live page: its elements hold no answers, and ask the host for them as the page opens.
// The elements are defined once for the file, as a page's script defines them once; each test
// says what the host answers.

const NOW = new Date("2026-11-01T12:00:00Z");
const answering: AnswerPage = (questions) =>
	answerPage(questions, fakeAsk(), { now: NOW, endpoint: "the admin" });

let host: AnswerPage = answering;
const calls: PageQuestions[] = [];
document.documentElement.lang = "en-US";
defineDataPage({
	live: (questions) => {
		calls.push(questions);
		return host(questions);
	},
});

afterEach(() => {
	document.body.innerHTML = "";
	calls.length = 0;
	host = answering;
});

const drawn = (id: string) => document.querySelector(`#${id} [data-dd=drawn]`);
/** Whether a chart's tile says it is waiting: "true", "false", or none where it has no tile. */
const busy = (id: string) => drawn(id)?.querySelector(".dd-tile")?.getAttribute("aria-busy");
const titleOf = (id: string) => drawn(id)?.querySelector(".dd-tile-title")?.textContent;
/** Whether a chart drew its answer: only an answered chart says how it was worked out. */
const worked = (id: string) => drawn(id)?.querySelector("details") !== null && drawn(id) !== null;
/** A value element and what it says: its text after its widget, and what a pointer over it reads. */
function said(id: string) {
	const element = document.querySelector(`#${id}`);
	const text = [...(element?.childNodes ?? [])].find((node) => node.nodeType === Node.TEXT_NODE);
	return {
		text: text?.textContent,
		why: element?.querySelector("[data-dd=why]")?.textContent,
		title: element?.getAttribute("title"),
		busy: element?.getAttribute("aria-busy"),
		sentence: element?.parentElement?.textContent,
	};
}
/** An answer script as a page's own script adds one: what a host answers for one element. */
async function answerScript(
	tag: "dd-value" | "dd-chart" = "dd-value",
	widget: unknown = NUMBER,
	from: AnswerPage = answering,
): Promise<HTMLScriptElement> {
	const answers = await from({ elements: [{ id: "v", tag, widget }] });
	const script = document.createElement("script");
	script.type = "application/json";
	script.dataset["dd"] = "answer";
	script.textContent = JSON.stringify(answers["v"]?.answers);
	return script;
}
/** A widget as a page's own script writes one into an element. */
function widgetPart(widget: unknown): HTMLScriptElement {
	const script = document.createElement("script");
	script.type = "application/json";
	script.dataset["dd"] = "widget";
	script.textContent = JSON.stringify(widget);
	return script;
}
/** A host that answers each call when told to, with the number of the call as each value's text. */
function numbering() {
	const go: (() => void)[] = [];
	const answerer: AnswerPage = async (questions) => {
		const text = String(go.length + 1);
		await new Promise<void>((answer) => {
			go.push(answer);
		});
		const answers = await answering(questions);
		return Object.fromEntries(Object.entries(answers).map(([id, a]) => [id, { ...a, text }]));
	};
	return { answerer, go };
}
/** A host whose reader may not see the number asked for: its answer holds no values, and says so. */
const hiding: AnswerPage = async (questions) => {
	const answers = await answering(questions);
	return Object.fromEntries(
		Object.entries(answers).map(([id, { answers: stored }]) => [
			id,
			{
				answers: Object.fromEntries(
					Object.entries(stored).map(([name, a]) => [name, { ...a, unreadable: true }]),
				),
				text: "–",
			},
		]),
	);
};
/** What is between a filled page's body tags. */
const bodyOf = (html: string) => /<body>([\s\S]*)<\/body>/u.exec(html)?.[1] ?? "";
/**
 * A host that answers `d` as it should, `c` with something that is no answer, `f` with an
 * answer that holds no part, and nothing else.
 */
const halfAnswering: AnswerPage = async (questions) => {
	const answers = await answering(questions);
	return {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- what a host that answers wrongly sends
		c: { rows: 3 } as never,
		f: { answers: {} },
		...(answers["d"] === undefined ? {} : { d: answers["d"] }),
	};
};

describe("what a live page asks through", () => {
	// A page whose script comes before its elements has each of them ask from its own listener
	// for the page being parsed: the same task, a microtask apart.
	it("asks once for elements that ask a microtask apart", async () => {
		const asked: PageQuestions[] = [];
		const live = liveOf((questions) => {
			asked.push(questions);
			return {};
		}, ENGLISH_PAGE);
		const first = live.ask({ id: "a", tag: "dd-chart", widget: BAR }, {});
		await Promise.resolve();
		await Promise.resolve();
		const second = live.ask({ id: "b", tag: "dd-value", widget: NUMBER }, {});
		await Promise.all([first, second]);
		expect(asked.map((questions) => questions.elements.map((element) => element.id))).toEqual([
			["a", "b"],
		]);
	});

	// A script that gives an element a widget and then another, before the call is sent.
	it("carries an element's last question when it asks again before the call is sent", async () => {
		const asked: PageQuestions[] = [];
		const live = liveOf((questions) => {
			asked.push(questions);
			return answering(questions);
		}, ENGLISH_PAGE);
		const element = {};
		const other = { ...NUMBER, title: "Another question" };
		const [first, second] = await Promise.all([
			live.ask({ id: "a", tag: "dd-value", widget: NUMBER }, element),
			live.ask({ id: "a", tag: "dd-value", widget: other }, element),
		]);
		expect(asked.map((questions) => questions.elements)).toEqual([
			[{ id: "a", tag: "dd-value", widget: other }],
		]);
		expect(second.answers["main"]).not.toHaveProperty("error");
		expect(first).toEqual(second);
	});

	it("tells two elements with no id that each needs one, not that they share one", async () => {
		const live = liveOf(answering, ENGLISH_PAGE);
		const answers = await Promise.all([
			live.ask({ id: "", tag: "dd-value", widget: NUMBER }, {}),
			live.ask({ id: "", tag: "dd-value", widget: NUMBER }, {}),
		]);
		expect(answers.map((a) => a.answers["main"])).toMatchObject([
			{ error: { message: "A dd-value needs an id that never changes." } },
			{ error: { message: "A dd-value needs an id that never changes." } },
		]);
	});
});

describe("an id two elements of a live page share", () => {
	it("is answered once, and the second element is told why it has no answer", async () => {
		const asked: PageQuestions[] = [];
		const live = liveOf((questions) => {
			asked.push(questions);
			return answering(questions);
		}, ENGLISH_PAGE);
		const [first, second] = await Promise.all([
			live.ask({ id: "a", tag: "dd-chart", widget: BAR }, {}),
			live.ask({ id: "a", tag: "dd-value", widget: NUMBER }, {}),
		]);
		expect(asked.map((questions) => questions.elements.map((element) => element.tag))).toEqual([
			["dd-chart"],
		]);
		expect(first.answers["main"]).not.toHaveProperty("error");
		expect(second).toMatchObject({
			text: "–",
			answers: {
				main: {
					error: { code: "ID_DUPLICATE", message: "Another element of this page has the same id." },
				},
			},
		});
	});
});

describe("a live page", () => {
	it("asks for every element in one call, and draws each from what comes back", async () => {
		let answer = () => {};
		host = async (questions) => {
			await new Promise<void>((go) => {
				answer = go;
			});
			return answering(questions);
		};
		document.body.innerHTML = `${value("v")}${chart("c")}${chart("d")}`;
		await vi.waitFor(() => {
			expect(calls).toHaveLength(1);
		});
		expect([busy("c"), busy("d"), said("v").busy]).toEqual(["true", "true", "true"]);
		answer();
		await vi.waitFor(() => {
			expect(worked("d")).toBe(true);
		});
		expect(calls).toEqual([
			{
				lang: "en-US",
				elements: [
					{ id: "v", tag: "dd-value", widget: NUMBER },
					{ id: "c", tag: "dd-chart", widget: BAR },
					{ id: "d", tag: "dd-chart", widget: BAR },
				],
			},
		]);
		expect([titleOf("c"), busy("c")]).toEqual(["Tasks by status", "false"]);
		expect(drawn("c")?.textContent).toContain("Fetched Nov 1, 2026, 12:00 PM from the admin");
		expect(said("v")).toEqual({
			text: "3",
			title: "Oct 1 to Oct 31. Fetched Nov 1, 2026, 12:00 PM from the admin",
			busy: null,
			sentence: expect.stringContaining("We have "),
		});
	});

	it("never asks for an element that holds its answer", async () => {
		const filled = await fill(pageOf(`${value("kept-value")}${chart("kept")}`));
		document.body.innerHTML = bodyOf(filled.html);
		await vi.waitFor(() => {
			expect(titleOf("kept")).toBe("Tasks by status");
		});
		expect(said("kept-value").text).toBe("3");
		expect(calls).toEqual([]);
	});

	it("says in each element why no answer came when its host cannot be asked", async () => {
		host = () => Promise.reject(new Error("This page is not connected to a server."));
		document.body.innerHTML = `${value("v")}${chart("c")}`;
		await vi.waitFor(() => {
			expect(drawn("c")?.textContent).toContain("This page is not connected to a server.");
		});
		expect(worked("c")).toBe(false);
		// A number that did not come is the mark for none, never a gap in its sentence.
		expect(said("v")).toMatchObject({
			text: "–",
			why: " (This page is not connected to a server.)",
			title: "This page is not connected to a server.",
			busy: null,
		});
	});

	it("keeps the answer a script gives a value while its host is still being asked", async () => {
		let answer = () => {};
		host = async (questions) => {
			await new Promise<void>((go) => {
				answer = go;
			});
			return answering(questions);
		};
		document.body.innerHTML = value("v");
		await vi.waitFor(() => {
			expect(said("v").busy).toBe("true");
		});
		document.querySelector("#v")?.append(await answerScript(), "41");
		await vi.waitFor(() => {
			expect(said("v").busy).toBeNull();
		});
		answer();
		await new Promise((later) => {
			setTimeout(later, 20);
		});
		expect(document.querySelector("#v script[data-dd=answer]")).not.toBeNull();
		expect(said("v").text).toBe("41");
	});

	it("stops waiting for a value whose widget stops reading while its host is asked", async () => {
		let answer = () => {};
		host = async (questions) => {
			await new Promise<void>((go) => {
				answer = go;
			});
			return answering(questions);
		};
		document.body.innerHTML = value("v");
		await vi.waitFor(() => {
			expect(said("v").busy).toBe("true");
		});
		const broken = document.createElement("script");
		broken.type = "application/json";
		broken.dataset["dd"] = "widget";
		broken.textContent = "{not json";
		document.querySelector("#v script")?.replaceWith(broken);
		await vi.waitFor(() => {
			expect(said("v").busy).toBeNull();
		});
		answer();
		await new Promise((later) => {
			setTimeout(later, 20);
		});
		expect(said("v")).toMatchObject({ text: undefined, busy: null });
	});

	it("writes only the answer to a value's last question, whichever answer comes last", async () => {
		const { answerer, go } = numbering();
		host = answerer;
		document.body.innerHTML = value("v");
		await vi.waitFor(() => {
			expect(calls).toHaveLength(1);
		});
		const other = { ...NUMBER, title: "Another question" };
		document.querySelector("#v script")?.replaceWith(widgetPart(other));
		await vi.waitFor(() => {
			expect(calls).toHaveLength(2);
		});
		// Its first widget again: the same question, asked a third time.
		document.querySelector("#v script")?.replaceWith(widgetPart(NUMBER));
		await vi.waitFor(() => {
			expect(calls).toHaveLength(3);
		});
		go[2]?.();
		await vi.waitFor(() => {
			expect(said("v").text).toBe("3");
		});
		go[0]?.();
		go[1]?.();
		await new Promise((later) => {
			setTimeout(later, 20);
		});
		expect(said("v")).toMatchObject({ text: "3", busy: null });
	});

	it("shows no number, and says nothing a pointer away, while a value waits on another question", async () => {
		const { answerer, go } = numbering();
		host = answerer;
		document.body.innerHTML = value("v");
		await vi.waitFor(() => {
			expect(calls).toHaveLength(1);
		});
		go[0]?.();
		await vi.waitFor(() => {
			expect(said("v").text).toBe("1");
		});
		expect(said("v").title).toContain("Fetched");
		document.querySelector("#v script")?.replaceWith(widgetPart({ ...NUMBER, title: "Another" }));
		await vi.waitFor(() => {
			expect(calls).toHaveLength(2);
		});
		expect(said("v")).toMatchObject({ text: undefined, title: null, busy: "true" });
		go[1]?.();
		await vi.waitFor(() => {
			expect(said("v").text).toBe("2");
		});
	});

	it("says a value its reader may not see is one they have no access to", async () => {
		host = hiding;
		document.body.innerHTML = `<p>Open tasks: ${value("v")}</p>`;
		await vi.waitFor(() => {
			expect(said("v").text).toBe("–");
		});
		expect(said("v")).toMatchObject({
			text: "–",
			title: "You don't have access to this data",
			why: " (You don't have access to this data)",
		});
	});

	it("says why a filled value has no number as a live one does, and stops when a number comes", async () => {
		const filled = document.createElement("dd-value");
		filled.id = "v";
		filled.append(widgetPart(NUMBER), await answerScript("dd-value", NUMBER, hiding), "–");
		document.body.append(filled);
		await vi.waitFor(() => {
			expect(said("v").why).toBe(" (You don't have access to this data)");
		});
		expect(said("v")).toMatchObject({ text: "–", title: "You don't have access to this data" });
		document.querySelector("#v script[data-dd=answer]")?.replaceWith(await answerScript());
		await vi.waitFor(() => {
			expect(said("v").why).toBeUndefined();
		});
		expect(said("v").title).toContain("Fetched");
		expect(calls).toHaveLength(0);
	});

	it("asks again for a chart whose own answer is taken away, and forgets what came while it had one", async () => {
		const { answerer, go } = numbering();
		host = answerer;
		document.body.innerHTML = chart("v");
		await vi.waitFor(() => {
			expect(calls).toHaveLength(1);
		});
		document.querySelector("#v")?.append(await answerScript("dd-chart", BAR));
		await vi.waitFor(() => {
			expect(worked("v")).toBe(true);
		});
		go[0]?.();
		await new Promise((later) => {
			setTimeout(later, 20);
		});
		document.querySelector("#v script[data-dd=answer]")?.remove();
		await vi.waitFor(() => {
			expect(calls).toHaveLength(2);
		});
		expect(busy("v")).toBe("true");
	});

	it("says no answer came for an element its host left out, or answered with something else", async () => {
		host = halfAnswering;
		document.body.innerHTML = `${chart("c")}${chart("d")}${chart("e")}${chart("f")}`;
		await vi.waitFor(() => {
			expect(worked("d")).toBe(true);
		});
		expect(drawn("c")?.textContent).toContain("No answer came for this.");
		expect(drawn("e")?.textContent).toContain("No answer came for this.");
		expect(drawn("f")?.textContent).toContain("No answer came for this.");
	});

	it("asks again for a chart given another widget, and never draws the answer to the one before", async () => {
		const waiting: (() => void)[] = [];
		host = async (questions) => {
			await new Promise<void>((go) => {
				waiting.push(go);
			});
			return answering(questions);
		};
		document.body.innerHTML = chart("c");
		await vi.waitFor(() => {
			expect(calls).toHaveLength(1);
		});
		const other = {
			kind: "bar",
			title: "Another question",
			queries: { main: { kind: "aggregate", source: "task", measures: [] } },
		};
		const widget = document.querySelector("#c script");
		const next = document.createElement("script");
		next.type = "application/json";
		next.dataset["dd"] = "widget";
		next.textContent = JSON.stringify(other);
		widget?.replaceWith(next);
		await vi.waitFor(() => {
			expect(calls).toHaveLength(2);
		});
		for (const go of waiting) go();
		await vi.waitFor(() => {
			expect(busy("c")).toBe("false");
		});
		expect(titleOf("c")).toBe("Another question");
	});

	it("leaves a chart whose widget does not read as it was, unasked", async () => {
		document.body.innerHTML = `<dd-chart id="broken"><script type="application/json" data-dd="widget">{not json</script></dd-chart><p><dd-value id="said"><script type="application/json" data-dd="widget">[]</script></dd-value></p>`;
		await vi.waitFor(() => {
			expect(drawn("broken")?.textContent).toBe(
				"This chart's question or answer could not be read.",
			);
		});
		expect(calls).toEqual([]);
	});
});
