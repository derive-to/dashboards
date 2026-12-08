import { type QueryAnswer, toWire, type WireQuery } from "@derive-to/dashboards-core";
import { useRef } from "react";
import useSWR from "swr";
import { DashboardsError } from "../client";
import { useDashboards } from "../context";
import { useDebounced } from "../debounce";
import { failureWords } from "../failure-words";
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
	// Anything else by the one rule for the page: setup advice goes to the console.
	return failureWords(error, messages);
}

/**
 * The query once typing pauses, with the text that names it: typing a label or a formula runs
 * the query when the typing stops, not on every key.
 */
function useSettled(current: WireQuery | undefined) {
	const text = current === undefined ? undefined : JSON.stringify(current);
	const sent = useDebounced(text, 300);
	const queries = useRef(new Map<string, WireQuery>());
	if (text !== undefined && current !== undefined && !queries.current.has(text)) {
		// Only the query on screen and the one last sent are ever asked for.
		for (const key of queries.current.keys()) if (key !== sent) queries.current.delete(key);
		queries.current.set(text, current);
	}
	return {
		sent,
		query: sent === undefined ? undefined : queries.current.get(sent),
		/** The query on screen is not yet the one asked for: the pause before it is sent. */
		waiting: text !== sent,
	};
}

/** The live answer to the query being built; the last one stays while the next loads. */
export function usePreview(state: BuilderState) {
	const { client, contextKey, messages } = useDashboards();
	const wire = wireOf(state);
	const { query, sent, waiting } = useSettled(wire.query);
	const answer = useSWR<{ answer: QueryAnswer; query: WireQuery }>(
		query === undefined ? null : ["dd-preview", sent, contextKey],
		() =>
			query === undefined
				? Promise.reject(new Error("No query."))
				: client.queryRun(query).then((answered) => ({ answer: answered, query })),
		{ keepPreviousData: true },
	);
	return {
		answer: answer.data?.answer,
		/** The query the answer drawn is for: while the next loads, the one before. */
		answered: answer.data?.query,
		error:
			(wire.problem === undefined ? undefined : messages.previewInvalid(wire.problem)) ??
			previewProblem(answer.error, messages),
		/** The answer drawn is not yet the one to the query on screen: waiting to ask, or asking. */
		loading: waiting || answer.isLoading || answer.isValidating,
	};
}
