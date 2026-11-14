// Dashboards in an MCP server, or any agent framework: two tools. dashboards_query reads
// (questions, the rows behind them, dashboards read out) and is marked read only, so clients
// can run it without asking; dashboards_api reaches every endpoint, edits included, which go to
// the agent's own draft until it publishes. Both run as the viewer the host names, so an agent
// can do what its person can and nothing more.
import type { Viewer } from "@derive-to/dashboards-core";
import { z } from "zod";
import { HttpError } from "../http";
import { type ApiServer, apiDescription, apiInput, runApi } from "./api";
import { refused, type ToolResult } from "./format";
import { queryInput, runQuery } from "./query";

export type { ToolResult } from "./format";

/** MCP's tool annotations: what a client may assume about a tool before it runs it. */
export type ToolAnnotations = {
	readOnlyHint?: boolean;
	destructiveHint?: boolean;
	idempotentHint?: boolean;
	openWorldHint?: boolean;
};

/** One tool as plain data, for MCP or any agent framework. */
export type DashboardTool = {
	name: string;
	title: string;
	description: string;
	inputSchema: z.ZodObject;
	annotations: ToolAnnotations;
	/**
	 * Runs the tool as `viewer`, checking its input against `inputSchema` first. A refusal comes
	 * back as an error result saying why and what to do.
	 */
	run: (input: unknown, viewer: Viewer) => Promise<ToolResult>;
};

export type DashboardToolsOptions = {
	/** Put before each tool's name; `dashboards_` by default. */
	prefix?: string;
	/** False leaves out dashboards_api, so an agent can read but never change anything. */
	api?: boolean;
	/** The link to a dashboard in your app, given with every dashboard the agent opens. */
	linkFor?: (dashboardId: string) => string;
};

/** An agent acts for its person: marked so, its edits are its own draft and history says an agent made them. */
const asAgent = (viewer: Viewer): Viewer =>
	viewer.agent === undefined ? { ...viewer, agent: { for: viewer.id } } : viewer;

const HINT =
	"Fix the input and call again; dashboards_query with op describe lists what can be asked.";

/**
 * A tool's run: the input checked against its schema (an agent framework may not check it),
 * then run as the agent acting for the viewer. A refusal becomes a result the model can act on;
 * anything else is a bug and throws.
 */
function guarded<S extends z.ZodObject>(
	schema: S,
	run: (input: z.infer<S>, viewer: Viewer) => Promise<ToolResult>,
): DashboardTool["run"] {
	return async (raw, viewer) => {
		const parsed = schema.safeParse(raw);
		if (!parsed.success)
			return refused(new HttpError(400, "BODY_INVALID", z.prettifyError(parsed.error)), HINT);
		try {
			return await run(parsed.data, asAgent(viewer));
		} catch (error) {
			return refused(error, HINT);
		}
	};
}

/** The two tools, as plain data: `name`, `description`, `inputSchema` (Zod), `annotations`, `run(input, viewer)`. */
export function dashboardTools(
	dashboards: ApiServer,
	options: DashboardToolsOptions = {},
): DashboardTool[] {
	const prefix = options.prefix ?? "dashboards_";
	const query: DashboardTool = {
		name: `${prefix}query`,
		title: "Ask about the data",
		description:
			"Answers questions from the data, as the signed-in person: describe what can be asked, ask a question (measures by groups over a time range, top N, compared with the period before), list the rows behind it, list dashboards, or open one with every tile answered. Start with op describe when unsure what exists.",
		inputSchema: queryInput,
		annotations: { readOnlyHint: true, openWorldHint: false },
		run: guarded(queryInput, (input, viewer) =>
			runQuery({ dashboards, viewer, linkFor: options.linkFor }, input),
		),
	};
	if (options.api === false) return [query];
	const api = apiInput(dashboards.routes);
	const apiTool: DashboardTool = {
		name: `${prefix}api`,
		title: "Dashboards API",
		description: apiDescription(dashboards.routes),
		inputSchema: api,
		annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
		run: guarded(api, (input, viewer) => runApi(dashboards, viewer, input)),
	};
	return [query, apiTool];
}

/** What a tool call carries besides its input, as the MCP SDK passes it: the caller's auth. */
export type McpCallExtra = {
	authInfo?: { token: string; clientId: string; scopes: string[]; extra?: Record<string, unknown> };
	sessionId?: string;
};

/** What `addDashboardTools` needs of an MCP server: `McpServer` from `@modelcontextprotocol/sdk` has it. */
export type McpServerLike = {
	registerTool(
		name: string,
		config: {
			title?: string;
			description?: string;
			inputSchema?: z.ZodObject;
			annotations?: ToolAnnotations;
		},
		callback: (input: Record<string, unknown>, extra: McpCallExtra) => Promise<ToolResult>,
	): unknown;
};

/**
 * Adds the two tools to an MCP server you already run. `viewer` reads the person from the
 * call (`extra.authInfo` from your MCP auth); none refuses the call.
 */
export function addDashboardTools(
	server: McpServerLike,
	dashboards: ApiServer,
	options: DashboardToolsOptions & {
		viewer: (extra: McpCallExtra) => Viewer | null | Promise<Viewer | null>;
	},
): void {
	for (const tool of dashboardTools(dashboards, options)) {
		const { name, title, description, inputSchema, annotations } = tool;
		const callback = async (
			input: Record<string, unknown>,
			extra: McpCallExtra,
		): Promise<ToolResult> => {
			const viewer = await options.viewer(extra);
			if (viewer === null)
				return {
					content: [{ type: "text", text: "UNAUTHORIZED: sign in to use dashboards." }],
					isError: true,
				};
			return tool.run(input, viewer);
		};
		server.registerTool(name, { title, description, inputSchema, annotations }, callback);
	}
}
