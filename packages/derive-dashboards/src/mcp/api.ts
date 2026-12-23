// dashboards_api: every endpoint by path, as the signed-in person. Edits, publishing, history,
// and each plugin's endpoints, with nothing to keep in step: the paths come from the server,
// and GET /meta/schemas gives each body's JSON Schema when the agent needs it.
import type { Viewer } from "@derive-to/dashboards-core";
import { strict } from "@derive-to/dashboards-core/schema";
import { z } from "zod";
import { ok, type ToolResult } from "./format";
import type { Callable } from "./query";

/** The longest answer handed back as text; the whole answer is always in the structured content. */
const MOST_TEXT = 20_000;

export type ApiServer = Callable & { routes: readonly { path: string; method: "GET" | "POST" }[] };

/** The tool's input: one of the server's paths, and the body it takes. */
export function apiInput(routes: ApiServer["routes"]) {
	const paths = routes.map((r) => r.path);
	const [first, ...rest] = paths;
	if (first === undefined) throw new Error("The dashboards server has no endpoints.");
	return strict({
		path: z.enum([first, ...rest]).describe("The endpoint to call."),
		body: z
			.record(z.string(), z.unknown())
			.optional()
			.describe(
				"The endpoint's body (none for a GET). GET /meta/schemas lists every body's JSON Schema.",
			),
	});
}

/** What the tool says it does: how editing goes, then every path with its method. */
export function apiDescription(routes: ApiServer["routes"]): string {
	return [
		"Calls any dashboards endpoint as the signed-in person, with their access. For questions and reading dashboards, prefer dashboards_query.",
		"Editing: POST /dashboards/new or /dashboards/draft/start opens your own draft; /dashboards/draft/apply applies commands (each answer gives the revision the next names); /dashboards/draft/preview shows what would go live; /dashboards/draft/publish puts it live. Nothing is live until publish. With forPerson: true, start, apply and steps work on the draft your person has open, who sees each edit as you make it; they publish it.",
		"A widget's query (widget.add, widget.setQuery) may be written like a question to dashboards_query: kind and ids may be left out, and filters may be a list. Here, name sources, measures and fields by id, not by label.",
		"Before choosing a chart, call GET /meta/schemas. If present, rendererKinds lists the kinds this dashboard UI draws. If absent, ask which UI will render it or use a documented kind.",
		"Paths:",
		...routes.map((r) => `${r.method} ${r.path}`),
	].join("\n");
}

/** Calls one endpoint as the viewer; the answer comes back as JSON text and structured content. */
export async function runApi(
	dashboards: ApiServer,
	viewer: Viewer,
	input: { path: string; body?: Record<string, unknown> | undefined },
	context?: unknown,
): Promise<ToolResult> {
	const route = dashboards.routes.find((r) => r.path === input.path);
	const body = route?.method === "GET" ? undefined : (input.body ?? {});
	const answer = await dashboards.call(input.path, {
		...(body === undefined ? {} : { body }),
		viewer,
		...(context === undefined ? {} : { context }),
	});
	const text = JSON.stringify(answer ?? null, null, 1);
	return ok(
		text.length > MOST_TEXT
			? `${text.slice(0, MOST_TEXT)}\n... cut; the whole answer is in the structured content.`
			: text,
		answer,
	);
}
