import type { Doc, EditStep } from "@derive-to/dashboards-core";
import useSWR from "swr";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import { stepWords } from "./EditBar";
import { Panel } from "./Panel";

/** The newest first, each with how many steps Undo takes back to stand just after it. */
const newestFirst = (steps: readonly EditStep[]) =>
	steps.map((step, i) => ({ step, after: steps.length - 1 - i })).toReversed();

/** The draft's steps as the server keeps them, read again at each of its revisions. */
function useDraftSteps(draft: DraftEditor["draft"]) {
	const { client, contextKey } = useDashboards();
	const { dashboardId: id = "", generation, revision } = draft ?? {};
	return useSWR(
		id === "" || client.draftSteps === undefined
			? null
			: ["dd-steps", id, generation, revision, contextKey],
		() => client.draftSteps?.(id),
		{ keepPreviousData: true },
	);
}

/**
 * The steps of the draft by name, newest first: picking one goes back to just after it, and the
 * first line to before them all. They are the server's, so they are there after a reload too.
 */
export function StepsPanel(props: { edit: DraftEditor; doc: Doc; onClose: () => void }) {
	const { messages, authorName } = useDashboards();
	const { edit, doc } = props;
	const read = useDraftSteps(edit.draft);
	const steps = read.data?.steps ?? [];
	const off = edit.busy || edit.retrying || read.isLoading;
	const back = (count: number) => {
		if (!off && count > 0) void edit.undo(count);
	};
	const row = (label: string, count: number, by?: string) => (
		<li key={count}>
			<button
				type="button"
				aria-current={count === 0 ? "step" : undefined}
				aria-disabled={off}
				onClick={() => {
					back(count);
				}}
			>
				{label}
				{by === undefined ? null : <span className="dd-muted">{by}</span>}
			</button>
		</li>
	);
	return (
		<Panel title={messages.steps} onClose={props.onClose}>
			{read.error !== undefined && read.data === undefined ? (
				<p className="dd-tile-note">{messages.readFailed}</p>
			) : (
				<ol className="dd-changes">
					{newestFirst(steps).map(({ step, after }) =>
						row(
							stepWords(step.commands, doc, messages),
							after,
							step.by === undefined ? undefined : (authorName?.(step.by) ?? messages.byAgent),
						),
					)}
					{row(messages.beforeSteps, steps.length)}
				</ol>
			)}
		</Panel>
	);
}
