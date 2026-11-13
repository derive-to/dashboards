import { type QueryAnswer, toWire, type WireQuery } from "@derive-dashboards/core";
import useSWR from "swr";
import { DashboardsError } from "../client";
import { useDashboards } from "../context";
import type { Messages } from "../messages";
import type { BuilderState } from "./base";

/** The wire query the preview runs, or why the stored one cannot run yet. */
function wireOf(state: BuilderState): { query?: WireQuery; problem?: string } {
	if (state.query === undefined) return {};
	try {
		return { query: toWire(state.query).wire };
	} catch (error) {
		return { problem: error instanceof Error ? error.message : "a part of it no longer resolves" };
	}
}

/** Why the preview did not draw, in the builder's words: what to do, not the server's sentence. */
function previewProblem(error: unknown, messages: Messages): string | undefined {
	if (error === undefined) return undefined;
	if (!(error instanceof DashboardsError))
		return error instanceof Error ? error.message : messages.previewFailed;
	if (error.code === "FORBIDDEN") return messages.previewForbidden;
	if (error.code === "QUERY_TIMEOUT") return messages.previewSlow;
	if (error.code === "QUERY_INVALID" || error.code === "QUERY_REFERENCE")
		return messages.previewInvalid(error.message);
	if (error.code === "RETRYABLE" || error.code === "INTERNAL") return messages.previewFailed;
	return error.message;
}

/** The live answer to the query being built; the last one stays while the next loads. */
export function usePreview(state: BuilderState) {
	const { client, messages } = useDashboards();
	const wire = wireOf(state);
	const { query } = wire;
	const answer = useSWR<QueryAnswer>(
		query === undefined ? null : ["dd-preview", JSON.stringify(query)],
		() => (query === undefined ? Promise.reject(new Error("No query.")) : client.queryRun(query)),
		{ keepPreviousData: true },
	);
	return {
		answer: answer.data,
		error:
			(wire.problem === undefined ? undefined : messages.previewInvalid(wire.problem)) ??
			previewProblem(answer.error, messages),
		loading: answer.isLoading || answer.isValidating,
	};
}
