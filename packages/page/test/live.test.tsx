import { afterEach, describe, expect, it, vi } from "vitest";
import { defineDataPage } from "../src/elements";
import { answerPage } from "../src/fill/answer";
import type { AnswerPage, PageQuestions } from "../src/format";
import { liveOf } from "../src/live";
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
	return {
		text: element?.lastChild?.textContent,
		title: element?.getAttribute("title"),
		busy: element?.getAttribute("aria-busy"),
		sentence: element?.parentElement?.textContent,
	};
}
/** What is between a filled page's body tags. */
const bodyOf = (html: string) => /<body>([\s\S]*)<\/body>/u.exec(html)?.[1] ?? "";
/** A host that answers `d` as it should, `c` with something that is no answer, and nothing else. */
const halfAnswering: AnswerPage = async (questions) => {
	const answers = await answering(questions);
	return {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- what a host that answers wrongly sends
		c: { rows: 3 } as never,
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
		}, "No answer came for this.");
		const first = live.ask({ id: "a", tag: "dd-chart", widget: BAR });
		await Promise.resolve();
		await Promise.resolve();
		const second = live.ask({ id: "b", tag: "dd-value", widget: NUMBER });
		await Promise.all([first, second]);
		expect(asked.map((questions) => questions.elements.map((element) => element.id))).toEqual([
			["a", "b"],
		]);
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
		expect(said("v")).toMatchObject({
			text: "",
			title: "This page is not connected to a server.",
			busy: null,
		});
	});

	it("says no answer came for an element its host left out, or answered with something else", async () => {
		host = halfAnswering;
		document.body.innerHTML = `${chart("c")}${chart("d")}${chart("e")}`;
		await vi.waitFor(() => {
			expect(worked("d")).toBe(true);
		});
		expect(drawn("c")?.textContent).toContain("No answer came for this.");
		expect(drawn("e")?.textContent).toContain("No answer came for this.");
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
