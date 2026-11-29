import "./suggestions.css";
import type { DraftResponse, MetaResponse } from "derive-dashboards/core";
import { answerSchemas, parseCommands } from "derive-dashboards/core/schema";
import { createDashboardsClient } from "derive-dashboards/react";
import { useEffect, useRef, useState } from "react";
import { type Addition, PROPOSAL_VIEWER } from "../src/suggestion-contract.ts";
import {
	addSuggestion,
	retryable,
	type SuggestionWrite,
	suggestWrite,
} from "./suggestion-write.ts";

type Proposal = { additions: Addition[]; model: MetaResponse };
type Target = { draft?: DraftResponse };

function message(failure: unknown) {
	return failure instanceof Error && !(failure instanceof TypeError)
		? failure.message
		: "The server didn’t confirm the request. Try again.";
}

function ProposalField({ label, value }: { label: string; value: string | undefined }) {
	if (value === undefined || value === "") return null;
	return (
		<div>
			<dt>{label}</dt>
			<dd>{value}</dd>
		</div>
	);
}

function ProposalCards({ proposal }: { proposal: Proposal }) {
	return (
		<ul className="acme-proposal-cards">
			{proposal.additions.map(({ widget }, i) => {
				const query = widget.queries.main;
				const source = proposal.model.sources.find((entry) => entry.name === query?.source);
				const label = (id: string) =>
					[...(source?.measures ?? []), ...(source?.dimensions ?? [])].find((m) => m.id === id)
						?.label ?? id;
				const measures = query?.measures.map((m) => label(m.measure)).join(", ");
				const groups = query?.dimensions?.map((m) => label(m.member)).join(", ");
				return (
					<li key={i}>
						<div className="acme-chart-icon" aria-hidden="true">
							<i />
							<i />
							<i />
						</div>
						<div>
							<strong>{widget.title}</strong>
							<p>
								{source?.label ?? query?.source} · {widget.kind}
							</p>
							<dl>
								<ProposalField label="Measure" value={measures} />
								<ProposalField label="Group by" value={groups} />
								<ProposalField
									label="Filters"
									value={query?.filters === undefined ? undefined : "Included"}
								/>
							</dl>
						</div>
					</li>
				);
			})}
		</ul>
	);
}

async function generate(prompt: string, viewer: string, signal: AbortSignal): Promise<Proposal> {
	const response = await fetch("/api/acme/suggest", {
		method: "POST",
		headers: { "Content-Type": "application/json", [PROPOSAL_VIEWER]: viewer },
		body: JSON.stringify({ prompt }),
		signal,
	});
	const body: unknown = await response.json();
	if (!response.ok) {
		const reason =
			typeof body === "object" && body !== null && "message" in body ? body.message : null;
		throw new Error(
			typeof reason === "string" ? reason : "The sample suggestions are unavailable.",
		);
	}
	return parseProposal(body);
}

function parseProposal(body: unknown): Proposal {
	if (typeof body !== "object" || body === null || !("commands" in body) || !("model" in body))
		throw new Error("The suggestion could not be opened.");
	const checked = parseCommands(body.commands);
	const model = answerSchemas["/meta"].safeParse(body.model);
	if (!checked.ok || !model.success) throw new Error("The suggestion could not be opened.");
	const additions = checked.commands.filter(
		(command): command is Addition => command.type === "widget.add",
	);
	if (additions.length !== checked.commands.length)
		throw new Error("The suggestion could not be opened.");
	return { additions, model: model.data };
}

function supportsGeneration(
	schemas: Awaited<ReturnType<ReturnType<typeof createDashboardsClient>["schemas"]>>,
) {
	const fields = schemas.bodies["/dashboards/draft/apply"]?.["properties"];
	return typeof fields === "object" && fields !== null && "expectedGeneration" in fields;
}

function useSuggestionFlow(viewer: string, dashboardId: string, onSaved: (id: string) => void) {
	const [client] = useState(() =>
		createDashboardsClient({ headers: () => ({ [PROPOSAL_VIEWER]: viewer }) }),
	);
	const dialog = useRef<HTMLDialogElement>(null);
	const task = useRef<AbortController | undefined>(undefined);
	const [target, setTarget] = useState<Target>();
	const [prompt, setPrompt] = useState("");
	const [title, setTitle] = useState("Task overview");
	const [proposal, setProposal] = useState<Proposal>();
	const [pending, setPending] = useState<SuggestionWrite>();
	const [busy, setBusy] = useState<"open" | "generate" | "save">();
	const [error, setError] = useState<string>();
	const [canRetry, setCanRetry] = useState(false);

	const resultHeading = useRef<HTMLHeadingElement>(null);
	const promptField = useRef<HTMLTextAreaElement>(null);
	useEffect(() => {
		dialog.current?.showModal();
		return () => task.current?.abort();
	}, []);
	useEffect(() => {
		if (proposal !== undefined) resultHeading.current?.focus();
		else if (target !== undefined) promptField.current?.focus();
	}, [proposal, target]);

	const run = async (
		action: NonNullable<typeof busy>,
		work: (signal: AbortSignal) => Promise<void>,
	) => {
		if (task.current !== undefined) return;
		const controller = new AbortController();
		task.current = controller;
		setBusy(action);
		setError(undefined);
		try {
			await work(controller.signal);
		} catch (failure) {
			if (!controller.signal.aborted) setError(message(failure));
		} finally {
			task.current = undefined;
			if (!controller.signal.aborted) setBusy(undefined);
		}
	};

	const openDraft = () =>
		run("open", async () => {
			setTarget({ draft: await client.startDraft(dashboardId) });
		});
	const propose = () =>
		run("generate", async (signal) => {
			const result = await generate(prompt.trim(), viewer, signal);
			if (!signal.aborted) setProposal(result);
		});
	const save = (write: SuggestionWrite) =>
		run("save", async () => {
			setPending(write);
			try {
				const added = await addSuggestion(client, write);
				onSaved(added.draft.dashboardId);
			} catch (failure) {
				setCanRetry(retryable(failure));
				throw failure;
			}
		});
	const reset = () => {
		setProposal(undefined);
		setTarget(undefined);
		setPending(undefined);
		setError(undefined);
		setCanRetry(false);
	};
	return {
		dialog,
		target,
		setTarget,
		prompt,
		setPrompt,
		title,
		setTitle,
		proposal,
		pending,
		busy,
		error,
		setError,
		canRetry,
		resultHeading,
		promptField,
		openDraft,
		propose,
		save,
		reset,
	};
}

type Flow = ReturnType<typeof useSuggestionFlow>;

function Destination({ flow }: { flow: Flow }) {
	if (flow.target !== undefined) {
		return (
			<p className="acme-suggest-destination">
				For <strong>{flow.target.draft?.doc.meta.title ?? "a new dashboard"}</strong>
			</p>
		);
	}
	return (
		<div className="acme-suggest-targets">
			<button
				type="button"
				className="dd-button"
				disabled={flow.busy !== undefined}
				onClick={() => {
					flow.setTarget({});
					flow.setError(undefined);
				}}
			>
				<b>Start a new dashboard</b>
				<span>Review a suggestion before creating a draft.</span>
			</button>
			<button
				type="button"
				className="dd-button"
				disabled={flow.busy !== undefined}
				onClick={() => void flow.openDraft()}
			>
				<b>Open my draft</b>
				<span>Start or resume a private draft for this dashboard.</span>
			</button>
		</div>
	);
}

function SuggestionPrompt({ flow }: { flow: Flow }) {
	if (flow.target === undefined) return null;
	const busy = flow.busy !== undefined;
	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				void flow.propose();
			}}
		>
			<label htmlFor="suggest-prompt">What would you like to see?</label>
			<textarea
				id="suggest-prompt"
				ref={flow.promptField}
				value={flow.prompt}
				rows={3}
				maxLength={500}
				placeholder="Show tasks by priority"
				disabled={busy}
				onChange={(event) => {
					flow.setPrompt(event.target.value);
				}}
			/>
			<div className="acme-suggest-actions">
				<button type="button" className="dd-button dd-quiet" disabled={busy} onClick={flow.reset}>
					Change destination
				</button>
				<button
					type="submit"
					className="dd-button dd-primary"
					disabled={busy || flow.prompt.trim() === ""}
				>
					Preview suggestion
				</button>
			</div>
		</form>
	);
}

function saveLabel(pending: SuggestionWrite | undefined, draft: DraftResponse | undefined) {
	if (pending !== undefined) return "Retry save";
	return draft === undefined ? "Create and add widgets" : "Add to my draft";
}

function ProposalActions({
	flow,
	proposal,
	onSaved,
}: {
	flow: Flow;
	proposal: Proposal;
	onSaved: (id: string) => void;
}) {
	const { pending, busy, canRetry, title, reset, save } = flow;
	const pendingId = pending?.draft?.dashboardId;
	const draft = flow.target?.draft;
	const terminal = pending !== undefined && !canRetry;
	return (
		<div className="acme-suggest-actions">
			{pendingId !== undefined && busy === undefined ? (
				<button
					type="button"
					className="dd-button dd-quiet"
					onClick={() => {
						onSaved(pendingId);
					}}
				>
					Open my draft
				</button>
			) : null}
			<button
				type="button"
				className="dd-button dd-quiet"
				disabled={busy === "save"}
				onClick={reset}
			>
				{terminal ? "Start a fresh suggestion" : "Dismiss suggestion"}
			</button>
			{terminal ? null : (
				<button
					type="button"
					className="dd-button dd-primary"
					disabled={busy !== undefined || title.trim() === ""}
					onClick={() =>
						void save(pending ?? suggestWrite(title.trim(), proposal.additions, draft))
					}
				>
					{saveLabel(pending, draft)}
				</button>
			)}
		</div>
	);
}

function ProposalReview({
	flow,
	proposal,
	onSaved,
}: {
	flow: Flow;
	proposal: Proposal;
	onSaved: (id: string) => void;
}) {
	return (
		<>
			<h3 tabIndex={-1} ref={flow.resultHeading}>
				Suggested widgets <span>Unsaved</span>
			</h3>
			<ProposalCards proposal={proposal} />
			{flow.target?.draft === undefined ? (
				<label className="acme-suggest-title">
					Dashboard name
					<input
						value={flow.title}
						maxLength={120}
						disabled={flow.pending !== undefined}
						onChange={(event) => {
							flow.setTitle(event.target.value);
						}}
					/>
				</label>
			) : null}
			<p className="acme-suggest-note">
				After you add these widgets, edit them in the visual builder and publish when you’re ready.
			</p>
			<ProposalActions flow={flow} proposal={proposal} onSaved={onSaved} />
		</>
	);
}

const progress = {
	save: "Saving to your draft…",
	open: "Opening your draft…",
	generate: "Preparing a suggestion…",
};

function SuggestDialog({
	viewer,
	dashboardId,
	onSaved,
	onClose,
}: {
	viewer: string;
	dashboardId: string;
	onSaved: (id: string) => void;
	onClose: () => void;
}) {
	const flow = useSuggestionFlow(viewer, dashboardId, onSaved);
	const { busy, dialog, error, proposal } = flow;
	return (
		<dialog
			ref={dialog}
			className="acme-suggest-dialog"
			aria-labelledby="suggest-heading"
			onCancel={(event) => {
				event.preventDefault();
				if (busy !== "save") onClose();
			}}
		>
			<header className="acme-suggest-header">
				<div>
					<p>Acme Tasks · sample suggestions</p>
					<h2 id="suggest-heading">Plan a dashboard</h2>
				</div>
				<button
					type="button"
					className="dd-button dd-quiet"
					onClick={onClose}
					disabled={busy === "save"}
					aria-label="Close suggestions"
				>
					×
				</button>
			</header>
			<div className="acme-suggest-body">
				<Destination flow={flow} />
				{proposal === undefined ? (
					<SuggestionPrompt flow={flow} />
				) : (
					<ProposalReview flow={flow} proposal={proposal} onSaved={onSaved} />
				)}
				{busy === undefined ? null : (
					<p className="acme-suggest-note" role="status">
						{progress[busy]}
					</p>
				)}
				{error === undefined ? null : (
					<p className="acme-suggest-error" role="alert">
						{error}
					</p>
				)}
			</div>
		</dialog>
	);
}

export function Suggestions({
	viewer,
	dashboardId,
	onSaved,
}: {
	viewer: string;
	dashboardId: string;
	onSaved: (id: string) => void;
}) {
	const [allowed, setAllowed] = useState(false);
	const [open, setOpen] = useState(false);
	const trigger = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		let current = true;
		const client = createDashboardsClient({ headers: () => ({ [PROPOSAL_VIEWER]: viewer }) });
		const load = async () => {
			const [list, schemas, feature] = await Promise.all([
				client.listDashboards(),
				client.schemas(),
				fetch("/api/acme/suggest"),
			]);
			if (current)
				setAllowed(
					feature.status === 204 &&
						list.can.create &&
						supportsGeneration(schemas) &&
						schemas.rendererKinds !== undefined,
				);
		};
		void load().catch(() => {
			// The optional panel stays hidden if this server cannot serve suggestions.
		});
		return () => {
			current = false;
		};
	}, [viewer]);
	if (!allowed) return null;
	return (
		<div className="acme-suggest-entry">
			<button
				ref={trigger}
				type="button"
				className="dd-button dd-quiet"
				onClick={() => {
					setOpen(true);
				}}
			>
				Suggest widgets
			</button>
			{open ? (
				<SuggestDialog
					viewer={viewer}
					dashboardId={dashboardId}
					onSaved={onSaved}
					onClose={() => {
						setOpen(false);
						requestAnimationFrame(() => trigger.current?.focus());
					}}
				/>
			) : null}
		</div>
	);
}
