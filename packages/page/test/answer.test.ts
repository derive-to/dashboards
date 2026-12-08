// @vitest-environment node
import type { WireQuery } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { answerPage } from "../src/fill/answer";
import type { Ask } from "../src/fill/ask";
import type { PageAnswer } from "../src/format";
import { answerOf, BAR, fakeAsk, NUMBER } from "./fixture";

// A live page holds no answers and asks its host for them as it opens. `answerPage` is what a
// host answers with: what `fillPage` would have stored for each element, read now.

const NOW = new Date("2026-11-01T12:00:00Z");
const at = { now: NOW, endpoint: "https://app.example.com/api/dashboards?key=secret" };
const chart = (id: string, widget: unknown = BAR) => ({ id, tag: "dd-chart", widget });
const value = (id: string, widget: unknown = NUMBER) => ({ id, tag: "dd-value", widget });

/** The code an element's answer was refused with; "answered" for one that was not. */
function codeOf(answer: PageAnswer | undefined): string {
	const main = answer?.answers["main"];
	return main !== undefined && "error" in main ? main.error.code : "answered";
}

/** An endpoint that refuses the first query of each batch, and answers the rest. */
const refusingFirst: Ask = (path, body) => {
	if (path !== "/query/batch") return fakeAsk()(path, body);
	const { queries } = body as { queries: WireQuery[] };
	return Promise.resolve([
		...queries.map((_q, i) =>
			i === 0
				? { i, ok: false, error: { code: "FORBIDDEN", message: "You may not read tasks." } }
				: { i, ok: true, result: answerOf([["open", 3]]) },
		),
		{ done: true },
	]);
};

/** An endpoint that refuses a whole batch one of whose queries has no measure, as the real one does. */
const strictBatch: Ask = (path, body) => {
	if (path !== "/query/batch") return fakeAsk()(path, body);
	const { queries } = body as { queries: WireQuery[] };
	const bad = queries.findIndex((query) => query.measures.length === 0);
	if (bad === -1) return fakeAsk()(path, body);
	return Promise.reject(
		Object.assign(new Error(`queries.${String(bad)}.measures: Too small.`), {
			code: "QUERY_INVALID",
		}),
	);
};

describe("answerPage", () => {
	it("keeps a query the endpoint would refuse a whole call for to its own element", async () => {
		const none = { ...BAR, queries: { main: { ...BAR.queries.main, measures: [] } } };
		const answers = await answerPage(
			{ elements: [chart("good"), chart("none", none)] },
			strictBatch,
			at,
		);
		expect(codeOf(answers["good"])).toBe("answered");
		expect(answers["none"]?.answers["main"]).toMatchObject({
			error: { code: "QUERY_INVALID", message: expect.stringContaining("measures") },
		});
	});

	it("answers each element with what the filling step would have stored for it", async () => {
		const answers = await answerPage({ elements: [chart("c"), value("v")] }, fakeAsk(), at);
		expect(Object.keys(answers)).toEqual(["c", "v"]);
		expect(answers["c"]?.answers["main"]).toMatchObject({
			rows: [["open", { t: "int", v: "3" }]],
			filledAt: "2026-11-01T12:00:00.000Z",
			endpoint: "https://app.example.com",
			labels: { task: "Tasks", "task.status": "Status" },
		});
		expect(answers["c"]?.text).toBeUndefined();
		expect(answers["v"]?.text).toBe("3");
		expect(JSON.stringify(answers)).not.toContain("secret");
	});

	it("asks the endpoint once for a whole page, and runs no check of its own against it", async () => {
		const asked: string[] = [];
		await answerPage({ elements: [chart("a"), chart("b"), value("v")] }, fakeAsk({ asked }), at);
		expect(asked.toSorted()).toEqual(["/meta", "/query/batch"]);
	});

	it("writes a value in the page's language", async () => {
		const thousands = fakeAsk({ answer: () => answerOf([["open", 12_345]]) });
		const [german, plain] = await Promise.all([
			answerPage({ lang: "de-DE", elements: [value("v")] }, thousands, at),
			answerPage({ lang: "not a tag", elements: [value("v")] }, thousands, at),
		]);
		expect(german["v"]?.text).toBe("12.345");
		expect(plain["v"]?.text).toBe("12,345");
	});

	it("gives an element that fails its check its own error, and answers the others", async () => {
		const asked: string[] = [];
		const answers = await answerPage(
			{
				elements: [
					chart("bad", { kind: "bar", title: "No queries" }),
					value("words", BAR),
					chart("", BAR),
					chart("good"),
				],
			},
			fakeAsk({ asked }),
			at,
		);
		const codes = Object.fromEntries(Object.entries(answers).map(([id, a]) => [id, codeOf(a)]));
		expect(codes).toMatchObject({ words: "VALUE_NOT_NUMBER", "": "ID_MISSING", good: "answered" });
		expect(codes["bad"]).not.toBe("answered");
		expect(answers["words"]?.text).toBe("–");
		expect(asked.filter((path) => path === "/query/batch")).toHaveLength(1);
	});

	it("gives a query the endpoint refuses that refusal, in the endpoint's words", async () => {
		const answers = await answerPage({ elements: [value("v"), chart("c")] }, refusingFirst, at);
		expect(answers["v"]).toEqual({
			answers: {
				main: {
					error: { code: "FORBIDDEN", message: "You may not read tasks." },
					filledAt: "2026-11-01T12:00:00.000Z",
					endpoint: "https://app.example.com",
				},
			},
			text: "–",
		});
		expect(answers["c"]?.answers["main"]).toHaveProperty("rows");
	});

	it("gives every element the refusal when the endpoint cannot be asked at all", async () => {
		const down: Ask = () =>
			Promise.reject(Object.assign(new Error("Sign in first."), { code: "UNAUTHENTICATED" }));
		const answers = await answerPage({ elements: [chart("c"), value("v")] }, down, at);
		expect(Object.values(answers).map((a) => a.answers["main"])).toEqual([
			expect.objectContaining({ error: { code: "UNAUTHENTICATED", message: "Sign in first." } }),
			expect.objectContaining({ error: { code: "UNAUTHENTICATED", message: "Sign in first." } }),
		]);
	});

	it("asks nothing when no element passes its check", async () => {
		const asked: string[] = [];
		const answers = await answerPage(
			{ elements: [chart("x", "not a widget")] },
			fakeAsk({ asked }),
		);
		expect(asked).toEqual([]);
		expect(answers["x"]?.answers["main"]).toHaveProperty("error");
	});

	it("answers an id once, for the first element that has it", async () => {
		const answers = await answerPage({ elements: [chart("c"), value("c")] }, fakeAsk(), at);
		expect(answers["c"]?.text).toBeUndefined();
		expect(answers["c"]?.answers["main"]).toHaveProperty("rows");
	});

	it.each([
		["nothing", undefined],
		["no elements", { lang: "en" }],
		["an element with no id", { elements: [{ tag: "dd-chart", widget: BAR }] }],
		["an element of another tag", { elements: [{ id: "x", tag: "script", widget: BAR }] }],
	])("refuses a question that is %s", async (_what, questions) => {
		await expect(answerPage(questions, fakeAsk())).rejects.toThrow(
			"A page asks with { elements }: each an id, a tag (dd-chart or dd-value) and its widget.",
		);
	});

	it("refuses more queries at once than a page a person reads asks", async () => {
		const queries = Object.fromEntries(
			["main", ...Array.from({ length: 19 }, (_, i) => `q${String(i)}`)].map((name) => [
				name,
				BAR.queries.main,
			]),
		);
		const elements = Array.from({ length: 21 }, (_, i) =>
			chart(`c${String(i)}`, { ...BAR, queries }),
		);
		const asked: string[] = [];
		const counting: Ask = (path, body) => {
			asked.push(path);
			return fakeAsk()(path, body);
		};
		await expect(answerPage({ elements }, counting, at)).rejects.toThrow(
			new RangeError("A page asks at most 400 queries at once; this one asked 420."),
		);
		expect(asked).toEqual([]);
		const fewer = await answerPage({ elements: elements.slice(0, 20) }, counting, at);
		expect(codeOf(fewer["c19"])).toBe("answered");
	});

	it("refuses more elements at once than a page a person reads holds", async () => {
		const many = Array.from({ length: 201 }, (_v, i) => chart(`c${String(i)}`));
		await expect(answerPage({ elements: many }, fakeAsk())).rejects.toThrow(
			"A page asks for at most 200 elements at once; this one asked for 201.",
		);
	});
});
