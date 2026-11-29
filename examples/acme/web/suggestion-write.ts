import { type DraftResponse, freeSpot } from "derive-dashboards/core";
import { type DashboardsClient, DashboardsError } from "derive-dashboards/react";
import type { Addition } from "../src/suggestion-contract.ts";

export type SuggestionWrite = {
	create: { title: string; requestId: string };
	additions: Addition[];
	draft: DraftResponse | undefined;
};

export function suggestWrite(
	title: string,
	additions: Addition[],
	draft: DraftResponse | undefined,
): SuggestionWrite {
	return {
		create: { title, requestId: crypto.randomUUID() },
		additions: additions.map((command) => ({
			...command,
			id: crypto.randomUUID(),
			commandId: crypto.randomUUID(),
		})),
		draft,
	};
}

/** The returned draft remains attached if adding widgets fails after Create succeeded. */
export async function addSuggestion(client: DashboardsClient, write: SuggestionWrite) {
	const draft = write.draft ?? (await client.newDashboard(write.create));
	write.draft = draft;
	const tab = draft.doc.tabs[0];
	if (tab === undefined) throw new Error("Open the dashboard to add a tab first.");
	const layout = [...tab.layout];
	const commands = write.additions.map((command) => {
		const at = freeSpot(layout, command.at);
		layout.push({ ...at, widget: command.id });
		return { ...command, tab: tab.id, at };
	});
	return client.applyDraft({
		dashboardId: draft.dashboardId,
		expectedGeneration: draft.generation,
		expectedRevision: draft.revision,
		commands,
	});
}

export function retryable(failure: unknown) {
	return (
		!(failure instanceof DashboardsError) ||
		failure.status >= 500 ||
		[408, 425, 429].includes(failure.status)
	);
}
