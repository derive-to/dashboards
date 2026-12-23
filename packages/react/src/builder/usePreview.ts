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

/** What there is to show while the query on screen is not yet answered. */
const NOTHING = { answer: undefined, error: undefined };

/** The live answer to the query being built. An answer is only ever shown for its own query. */
export function usePreview(state: BuilderState) {
	const { client, contextKey, messages } = useDashboards();
	const wire = wireOf(state);
	const { query, sent, waiting } = useSettled(wire.query);
	const asked = useSWR<{ answer: QueryAnswer; query: WireQuery; text: string | undefined }>(
		query === undefined ? null : ["dd-preview", sent, contextKey],
		() =>
			query === undefined
				? Promise.reject(new Error("No query."))
				: client.queryRun(query).then((answer) => ({ answer, query, text: sent })),
		{ keepPreviousData: true },
	);
	const last = asked.data;
	const own = last !== undefined && last.text === sent ? last.answer : undefined;
	const failed: unknown = asked.error;
	const shown = waiting ? NOTHING : { answer: own, error: failed };
	return {
		answer: shown.answer,
		/** The last answer in and the query it is for: how a value reads while the next one loads. */
		last,
		error:
			(wire.problem === undefined ? undefined : messages.previewInvalid(wire.problem)) ??
			previewProblem(shown.error, messages),
		/** The query on screen is not answered yet: waiting to ask, or asking. */
		loading: waiting || asked.isLoading || asked.isValidating,
	};
}
