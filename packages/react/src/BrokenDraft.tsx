import type { CommandBody, EditStep } from "@derive-to/dashboards-core";
import { useRef, useState } from "react";
import useSWR from "swr";
import { ConfirmButton } from "./ConfirmButton";
import { DashboardsError } from "./client";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import { stepWords } from "./EditBar";
import { Panel } from "./Panel";
import type { Board } from "./useBoard";
import { useWriteRetry } from "./write-retry";

/** A step with an id for each of its edits, so one sent twice is taken once. */
const identified = ({ commands }: EditStep) =>
	commands.map((body: CommandBody) => ({ ...body, commandId: crypto.randomUUID() }));

/** Whether the server refused an edit for what it says, not for when it came. */
const refused = (failure: unknown) =>
	failure instanceof DashboardsError &&
	failure.status < 500 &&
	failure.code !== "DRAFT_CONFLICT" &&
	failure.code !== "RETRYABLE";

/**
 * The published dashboard copied to a new one, with the draft's steps taken again on it one at a
 * time: a step the server refuses is left out, and the copy says how many were.
 */
function useCopy(board: Board, steps: readonly EditStep[]) {
	const { client, messages } = useDashboards();
	const write = useWriteRetry();
	const [made, setMade] = useState<{ id: string; left: number }>();
	const asked = useRef<{ requestId: string; steps: ReturnType<typeof identified>[] } | undefined>(
		undefined,
	);
	const copy = (dashboardId: string) => {
		if (write.retry === true) {
			write.retryWrite();
			return;
		}
		asked.current ??= {
			requestId: crypto.randomUUID(),
			steps: steps.map((step) => identified(step)),
		};
		const ask = asked.current;
		const { version } = board;
		write.start(async () => {
			let draft = await client.newDashboard({
				title: messages.copyOf(board.doc?.meta.title ?? ""),
				requestId: ask.requestId,
				...(version === 0 ? {} : { from: { dashboardId, version } }),
			});
			let left = 0;
			for (const commands of ask.steps) {
				try {
					// oxlint-disable-next-line no-await-in-loop -- each step is taken on the draft the one before left
					const applied = await client.applyDraft({
						dashboardId: draft.dashboardId,
						expectedRevision: draft.revision,
						commands,
					});
					({ draft } = applied);
				} catch (failure) {
					if (!refused(failure)) throw failure;
					left += 1;
				}
			}
			setMade({ id: draft.dashboardId, left });
		});
	};
	return { ...write, made, copy };
}

type OnCopied = ((dashboardId: string) => void) | undefined;

/** The copy made: what was left out of it, and the way to it. */
function Copied({ made, onCopied }: { made: { id: string; left: number }; onCopied: OnCopied }) {
	const { messages } = useDashboards();
	return (
		<>
			<p className="dd-tile-note" role="status">
				{made.left === 0 ? messages.dashboardCopied : messages.stepsLeftOut(made.left)}
			</p>
			{onCopied === undefined ? null : (
				<button
					type="button"
					className="dd-button dd-primary"
					onClick={() => {
						onCopied(made.id);
					}}
				>
					{messages.openCopy}
				</button>
			)}
		</>
	);
}

/**
 * A draft kept in a form the server cannot read. Nothing in it is lost: its steps are listed by
 * name, they can be taken again on a copy of the dashboard, and only the person drops it.
 */
export function BrokenDraft(props: {
	dashboardId: string;
	board: Board;
	edit: DraftEditor;
	onCopied?: OnCopied;
}) {
	const { client, contextKey, messages } = useDashboards();
	const { dashboardId, board, edit, onCopied } = props;
	const { doc } = board;
	const read = useSWR(["dd-steps", dashboardId, "unreadable", contextKey], () =>
		client.draftSteps?.(dashboardId),
	);
	const { steps = [], draft } = read.data ?? {};
	const { made, copy, busy, error, retry } = useCopy(board, steps);
	const discard = async () => {
		if (draft === undefined) return;
		await client.discardDraft({
			dashboardId,
			expectedRevision: draft.revision,
			expectedGeneration: draft.generation,
		});
		await edit.start();
	};
	return (
		<Panel title={messages.draftUnreadable} onClose={edit.giveUp}>
			<ol className="dd-timeline">
				{doc === undefined
					? null
					: steps.map((step, i) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: steps are only read here, in the order taken.
							<li key={i}>{stepWords(step.commands, doc, messages)}</li>
						))}
			</ol>
			<footer className="dd-panel-foot">
				{error === undefined ? null : (
					<p className="dd-draft-error" role="alert">
						{error}
					</p>
				)}
				{made === undefined ? (
					<button
						type="button"
						className="dd-button dd-primary"
						disabled={busy || read.data === undefined}
						onClick={() => {
							copy(dashboardId);
						}}
					>
						{retry === true ? messages.retrySave : messages.copyDraft}
					</button>
				) : (
					<Copied made={made} onCopied={onCopied} />
				)}
				<ConfirmButton
					label={messages.discard}
					confirm={messages.discardConfirm}
					busy={busy || draft === undefined}
					onConfirm={() => void edit.run(discard)}
				/>
			</footer>
		</Panel>
	);
}
