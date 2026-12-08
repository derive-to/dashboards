// @vitest-environment node
import * as kit from "@aniraga/open-artifact-server";
import { describe, expect, it } from "vitest";
import type { Ask } from "../src/fill/ask";
import { type DataPagesOptions, dataPagesWith } from "../src/open-artifact/plugin";
import { BAR, chart, fakeAsk, fill, pageOf, value } from "./fixture";

// The plugin on a real open-artifact server (its memory backend, no network): what is stored,
// what is served, what is refused, and what a live page is answered, each as the kit does it.
// The plugin is built from the kit's own parts handed in, so this is where a change in the
// kit's plugin or tool shape shows.

const SCRIPT = "/* the page script */";
const GRANTS: Record<string, readonly string[]> = {
	ada: ["view", "comment", "interact", "edit", "manage"],
	finn: ["view", "comment"],
};

type Server = {
	request: (path: string, init?: RequestInit) => Response | Promise<Response>;
};

/** A server with the plugin, and each actor's own `ask`: who was asked for is written down. */
function serverOf(options: Partial<DataPagesOptions> = {}, asks: Record<string, Ask> = {}) {
	const askedAs: (string | null)[] = [];
	const plugin = dataPagesWith(
		kit,
		{
			ask: (actor) => {
				askedAs.push(actor?.id ?? null);
				return asks[actor?.id ?? ""] ?? fakeAsk();
			},
			...options,
		},
		{ script: () => SCRIPT },
	);
	const app: Server = kit.createArtifactServer({
		...kit.memory(),
		assets: { runtime: "/* the kit's runtime */", relay: "", viewer: "" },
		host: {
			actor: (c) => {
				const id = c.req.header("x-actor");
				return id === undefined ? null : { id, name: id };
			},
			can: (actor, verb) => (GRANTS[actor?.id ?? ""] ?? []).includes(verb),
		},
		plugins: [...kit.starterKit(), plugin],
	});
	const as = (who: string) => ({ "content-type": "application/json", "x-actor": who });
	const json = async (response: Response): Promise<Record<string, unknown>> =>
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the kit's own JSON answers, read by the tests below
		(await response.json()) as Record<string, unknown>;
	return {
		askedAs,
		/** Publishes a page as a new artifact: its status, and its id or why it was refused. */
		create: async (html: string, who = "ada") => {
			const response = await app.request("/artifacts", {
				method: "POST",
				headers: as(who),
				body: JSON.stringify({ title: "The month in review", html }),
			});
			const body = await json(response);
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the kit's own answer to a create
			const id = (body["artifact"] as { id?: string } | undefined)?.id ?? "";
			return { status: response.status, id, error: body["error"] };
		},
		/** A version as the kit serves it to a reader. */
		served: async (id: string, who = "finn") => {
			const response = await app.request(`/artifacts/${id}/versions/1/content`, {
				headers: as(who),
			});
			return String((await json(response))["html"]);
		},
		exported: (id: string) =>
			app.request(`/artifacts/${id}/versions/1/export`, { headers: as("finn") }),
		/** One tool call over the kit's MCP endpoint, as a page in a reader's frame makes it. */
		call: async (who: string, name: string, args: Record<string, unknown>) => {
			const response = await app.request("/mcp", {
				method: "POST",
				headers: { ...as(who), accept: "application/json, text/event-stream" },
				body: JSON.stringify({
					jsonrpc: "2.0",
					id: 1,
					method: "tools/call",
					params: { name, arguments: args },
				}),
			});
			const text = await response.text();
			const data = /^data: (.*)$/mu.exec(text)?.[1] ?? text;
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a JSON-RPC answer, read by the tests below
			return JSON.parse(data) as {
				result?: { isError?: boolean; structuredContent?: unknown; content?: { text?: string }[] };
				error?: { message?: string };
			};
		},
	};
}

const filledPage = async (body: string) => (await fill(pageOf(body))).html;

/** An endpoint that does not know the measure a page asks for, and says what it likely meant. */
const unknownMeasure: Ask = (path, body) =>
	path === "/query/validate"
		? Promise.resolve({
				issues: [
					{
						code: "UNKNOWN_MEMBER",
						message: 'No measure "task.cuont". Did you mean "task.count"?',
						path: ["measures", 0, "measure"],
					},
				],
			})
		: fakeAsk()(path, body);

/** An endpoint that runs no query for its viewer. */
const financeOnly: Ask = (path, body) =>
	path === "/query/batch"
		? Promise.reject(Object.assign(new Error("Finance only."), { code: "FORBIDDEN" }))
		: fakeAsk()(path, body);

/** What the plugin tells an agent, by whether pages are live. */
const instructions = (live: boolean): string =>
	dataPagesWith(kit, { ask: () => fakeAsk(), live }, { script: () => SCRIPT }).instructions ?? "";

describe("data pages in open-artifact", () => {
	it("serves a filled page with the plugin's script in place of the page's own tag", async () => {
		const server = serverOf();
		const html = await filledPage(`${value("v")}${chart("c")}`);
		expect(html).toContain("cdn.jsdelivr.net/npm/derive-dashboards@9.9.9");
		const made = await server.create(html);
		expect(made.status).toBe(201);
		const served = await server.served(made.id);
		expect(served).not.toContain("cdn.jsdelivr.net");
		expect(served.split(SCRIPT)).toHaveLength(2);
		expect(served).not.toContain("deriveDataPage");
		expect(served).toContain('data-dd="answer"');
	});

	it("marks each chart to take comments, named by its widget's title, and keeps what the author wrote", async () => {
		const server = serverOf();
		const named = { ...BAR, title: 'Tasks "open" & <done>' };
		const own = `<dd-chart id="mine" data-anchor="own" aria-label="Mine"><script type="application/json" data-dd="widget">${JSON.stringify(BAR)}</script></dd-chart>`;
		const made = await server.create(await filledPage(`${chart("c", named)}${own}${value("v")}`));
		const served = await server.served(made.id);
		expect(served).toContain(
			'<dd-chart id="c" data-anchor="c" role="figure" aria-label="Tasks &quot;open&quot; &amp; &lt;done&gt;">',
		);
		// A name is read out with a role: the author's name is kept, and the chart is a figure.
		expect(served).toContain(
			'<dd-chart id="mine" data-anchor="own" aria-label="Mine" role="figure">',
		);
		expect(served).toContain('<dd-value id="v">');
	});

	it("leaves a page with no data element as it is, and does not load the page script into it", async () => {
		const server = serverOf({ live: true });
		const made = await server.create(
			"<!doctype html><html><head></head><body><p>Hi.</p></body></html>",
		);
		expect(made.status).toBe(201);
		const served = await server.served(made.id);
		expect(served).toContain(">Hi.</p></body>");
		expect(served).not.toContain("data-anchor");
		expect(served).not.toContain(SCRIPT);
		expect(served).not.toContain("deriveDataPage");
		expect(server.askedAs).toEqual([]);
	});

	it("loads the page script into a page that has no tag of its own, where its head ends", async () => {
		const server = serverOf();
		const made = await server.create(
			`<!doctype html><html lang="en"><head><title>T</title></head><body>${value("v")}</body></html>`,
		);
		const served = await server.served(made.id);
		expect(served).toContain(`<script data-dd="runtime">${SCRIPT}</script></head>`);
	});

	it("checks a page as its publisher, and refuses a version with each problem named", async () => {
		const server = serverOf({}, { ada: unknownMeasure });
		const made = await server.create(
			pageOf(
				`${chart("c")}<dd-chart><script data-dd="widget" type="application/json">{}</script></dd-chart>`,
			),
		);
		expect(made.status).toBe(422);
		expect(made.error).toContain("This data page did not pass its check.");
		expect(made.error).toContain(
			'c queries.main.measures.0.measure: UNKNOWN_MEMBER No measure "task.cuont". Did you mean "task.count"?',
		);
		expect(made.error).toContain("ID_MISSING");
		expect(server.askedAs).toEqual(["ada"]);
	});

	it("refuses a page for a publisher the endpoint has no viewer for, saying so", async () => {
		const server = serverOf({
			ask: () => {
				throw new Error("No viewer for this person.");
			},
		});
		const made = await server.create(pageOf(chart("c")));
		expect(made.status).toBe(422);
		expect(made.error).toContain("No viewer for this person.");
	});

	it("has no tool, and no way to ask, where live pages are off", async () => {
		const server = serverOf();
		const made = await server.create(pageOf(chart("c")));
		expect(made.status).toBe(201);
		expect(await server.served(made.id)).not.toContain("deriveDataPage");
		const answer = await server.call("finn", "artifact_dd_answers", {
			artifactId: made.id,
			questions: { elements: [] },
		});
		expect(answer.result?.structuredContent).toBeUndefined();
	});

	it("answers a live page as whoever is reading it", async () => {
		const server = serverOf({ live: true, endpoint: "the admin" }, { finn: financeOnly });
		const made = await server.create(pageOf(`${value("v")}${chart("c")}`));
		expect(made.status).toBe(201);
		const served = await server.served(made.id);
		expect(served.indexOf("deriveDataPage")).toBeGreaterThan(-1);
		expect(served.indexOf("deriveDataPage")).toBeLessThan(served.indexOf(SCRIPT));
		const questions = {
			lang: "en-US",
			elements: [
				{
					id: "v",
					tag: "dd-value",
					widget: {
						kind: "number",
						title: "Tasks",
						queries: {
							main: {
								kind: "aggregate",
								source: "task",
								measures: [{ id: "n", measure: "task.count" }],
							},
						},
					},
				},
				{ id: "c", tag: "dd-chart", widget: BAR },
			],
		};
		const [ada, finn] = await Promise.all([
			server.call("ada", "artifact_dd_answers", { artifactId: made.id, questions }),
			server.call("finn", "artifact_dd_answers", { artifactId: made.id, questions }),
		]);
		expect(ada.result?.structuredContent).toMatchObject({
			answers: {
				v: { text: "3", answers: { main: { endpoint: "the admin" } } },
				c: { answers: { main: { rows: [["open", { t: "int", v: "3" }]] } } },
			},
		});
		expect(finn.result?.structuredContent).toMatchObject({
			answers: {
				v: {
					text: "–",
					answers: { main: { error: { code: "FORBIDDEN", message: "Finance only." } } },
				},
				c: { answers: { main: { error: { code: "FORBIDDEN", message: "Finance only." } } } },
			},
		});
		expect(server.askedAs).toEqual(["ada", "ada", "finn"]);
	});

	it("answers no one who may not open the artifact, and says what is wrong with a question", async () => {
		const server = serverOf({ live: true });
		const made = await server.create(pageOf(chart("c")));
		const [stranger, shapeless] = await Promise.all([
			server.call("mallory", "artifact_dd_answers", {
				artifactId: made.id,
				questions: { elements: [] },
			}),
			server.call("finn", "artifact_dd_answers", { artifactId: made.id, questions: "all of it" }),
		]);
		expect(stranger.result?.isError).toBe(true);
		expect(stranger.result?.structuredContent).toBeUndefined();
		expect(shapeless.result?.isError).toBe(true);
		expect(shapeless.result?.content?.[0]?.text).toBe(
			"A page asks with { elements }: each an id, a tag (dd-chart or dd-value) and its widget.",
		);
		expect(server.askedAs).toEqual(["ada", "finn"]);
	});

	it("refuses to export a live version, which a saved copy could not draw, and exports a filled one", async () => {
		const server = serverOf({ live: true });
		const [live, filled] = await Promise.all([
			server.create(pageOf(chart("c"))),
			server.create(await filledPage(chart("c"))),
		]);
		const [refused, saved] = await Promise.all([
			server.exported(live.id),
			server.exported(filled.id),
		]);
		expect(refused.status).toBe(422);
		expect(await refused.text()).toContain("This version reads its numbers as it opens");
		expect(saved.status).toBe(200);
		expect(await saved.text()).toContain(SCRIPT);
	});

	it("tells an agent how to write a data page, by whether pages are live", () => {
		expect(instructions(false)).toContain("Fill the page before you publish it");
		expect(instructions(true)).toContain("as whoever opens it");
		expect(instructions(true)).not.toContain("Fill the page before you publish it");
	});
});
