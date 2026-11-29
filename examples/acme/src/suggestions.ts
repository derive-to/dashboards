import type { MetaResponse } from "derive-dashboards/core";
import { commandSchema } from "derive-dashboards/core/schema";
import { type acmeDashboards, viewerOf } from "./app.ts";

import { type Addition, PROPOSAL_VIEWER } from "./suggestion-contract.ts";

type Suggest = (input: {
	prompt: string;
	model: MetaResponse;
	kinds: readonly string[];
	signal: AbortSignal;
}) => readonly unknown[] | Promise<unknown>;

/** Deterministic sample suggestions for the Acme fixture. A host supplies its own provider. */
export const sampleSuggestions: Suggest = ({ prompt, model, kinds }) => {
	const task = model.sources.find((source) => source.name === "task");
	if (task?.measures.some((measure) => measure.id === "task.count") !== true) return [];
	const field = /priority/u.test(prompt.toLowerCase()) ? "task.priority" : "task.status";
	const group = task.dimensions.find((dimension) => dimension.id === field);
	const kind = kinds.includes("bar") ? "bar" : "table";
	if (!kinds.includes(kind) || group === undefined) return [];
	return [
		{
			type: "widget.add",
			commandId: "sample-command",
			id: "sample-widget",
			tab: "main",
			at: { x: 0, y: 0, w: 6, h: 4 },
			widget: {
				title: `Tasks by ${group.label.toLowerCase()}`,
				kind,
				queries: {
					main: {
						kind: "aggregate",
						source: task.name,
						measures: [{ id: "n", measure: "task.count" }],
						dimensions: [{ id: "group", member: group.id }],
					},
				},
			},
		},
	];
};

function additions(output: unknown, kinds: readonly string[]): Addition[] {
	if (!Array.isArray(output) || output.length === 0 || output.length > 100) return [];
	const commands: Addition[] = [];
	const inputs: unknown[] = output;
	for (const input of inputs) {
		const result = commandSchema.safeParse(input);
		if (
			!result.success ||
			result.data.type !== "widget.add" ||
			!kinds.includes(result.data.widget.kind)
		)
			return [];
		commands.push(result.data);
	}
	return commands;
}

const error = (message: string, status: number) => Response.json({ message }, { status });

function promptOf(body: unknown): string {
	return typeof body === "object" &&
		body !== null &&
		"prompt" in body &&
		typeof body.prompt === "string"
		? body.prompt.trim()
		: "";
}

/** Acme's opt-in example. Generation reads metadata for this session and writes no draft. */
export function suggestionEndpoint(dash: ReturnType<typeof acmeDashboards>, suggest: Suggest) {
	return async (request: Request) => {
		const viewer = viewerOf(request);
		if (viewer === null) return error("Sign in to make a suggestion.", 401);
		if (viewer.agent !== undefined) return error("Open suggestions from a person’s session.", 403);
		if (viewer.id !== request.headers.get(PROPOSAL_VIEWER))
			return error("The active account changed. Open a new suggestion.", 409);
		const prompt = promptOf(await request.json().catch(() => null));
		if (prompt.length === 0 || prompt.length > 500)
			return error("Enter a dashboard request up to 500 characters.", 400);
		try {
			const [list, model, schemas] = await Promise.all([
				dash.api.listDashboards({ request }),
				dash.api.meta({ request }),
				dash.api.schemas({ request }),
			]);
			if (!list.can.create) return error("This account has read-only access.", 403);
			const kinds = schemas.rendererKinds;
			if (kinds === undefined)
				return error("Open the visual builder to choose an available chart.", 409);
			const commands = additions(
				await suggest({ prompt, model, kinds, signal: request.signal }),
				kinds,
			);
			if (commands.length === 0)
				return error(
					"No chart fits this request. Try a different request or open the visual builder.",
					422,
				);
			return Response.json({ commands, model });
		} catch {
			return error("The suggestion could not load. Try again or open the visual builder.", 503);
		}
	};
}
