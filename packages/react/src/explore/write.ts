import type { CommandBody, DraftResponse } from "@derive-to/dashboards-core";
import type { DashboardsClient } from "../client";
import { DashboardsError } from "../errors";
import { failureWords } from "../failure-words";
import type { Messages } from "../messages";

/**
 * One press of Add to dashboard or Save to tile: the ids it writes under, made once, so a press
 * tried again after an answer that never came adds nothing twice (the server takes a command id
 * once, and a request id makes one dashboard).
 */
export type Press = { commandIds: readonly string[]; widgetId: string; requestId: string };

/** A press's ids, made from `uuid` once per press. */
export function pressOf(uuid: () => string, commands: number): Press {
	return {
		commandIds: Array.from({ length: commands }, () => uuid()),
		widgetId: `w${uuid().slice(0, 8)}`,
		requestId: uuid(),
	};
}

/** What a press is refused with, in words for a person: no edit, removed, out of date, or the server's own. */
export function refusalWords(failure: unknown, messages: Messages): string {
	if (!(failure instanceof DashboardsError)) return failureWords(failure, messages);
	if (failure.code === "FORBIDDEN") return messages.exploreCannotEdit;
	if (failure.code === "NOT_FOUND") return messages.exploreRemoved;
	if (failure.code === "DRAFT_CONFLICT") return messages.exploreOutOfDate;
	if (failure.code === "STORE_REQUIRED") return messages.exploreNoStore;
	return failureWords(failure, messages);
}

/** A refusal of the press's own: what the draft it opened says it cannot take. */
export class NotApplied extends Error {
	constructor(readonly words: string) {
		super(words);
		this.name = "NotApplied";
	}
}

/**
 * The edits a draft takes, made from it as it is: none where it already has what the press
 * wrote (an answer lost after it was written), or a refusal in words (`NotApplied`).
 */
type Edits = (draft: DraftResponse) => readonly CommandBody[];

async function applyOnce(
	client: DashboardsClient,
	draft: DraftResponse,
	edits: Edits,
	press: Press,
): Promise<DraftResponse> {
	const bodies = edits(draft);
	if (bodies.length === 0) return draft;
	const commands = bodies.map((body, i) => ({
		...body,
		commandId: press.commandIds[i] ?? `${press.requestId}:${String(i)}`,
	}));
	const applied = await client.applyDraft({
		dashboardId: draft.dashboardId,
		expectedRevision: draft.revision,
		...(draft.guardedDraftWrites === true ? { expectedGeneration: draft.generation } : {}),
		commands,
	});
	return applied.draft;
}

/**
 * Applies a press's edits to the viewer's draft of a dashboard, all in one `apply`: the draft
 * opened (or the one given, a new dashboard's), then read again and tried once more where it
 * changed elsewhere in between (`DRAFT_CONFLICT`). A second conflict is the caller's to say.
 */
export async function writeToDraft(
	client: DashboardsClient,
	opened: DraftResponse | string,
	edits: Edits,
	press: Press,
): Promise<DraftResponse> {
	const id = typeof opened === "string" ? opened : opened.dashboardId;
	const draft = typeof opened === "string" ? await client.startDraft(id) : opened;
	try {
		return await applyOnce(client, draft, edits, press);
	} catch (failure) {
		if (!(failure instanceof DashboardsError) || failure.code !== "DRAFT_CONFLICT") throw failure;
		return applyOnce(client, await client.startDraft(id), edits, press);
	}
}
