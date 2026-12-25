import {
	type CommandBody,
	type Doc,
	type DraftResponse,
	diffDocs,
	reduceAll,
} from "@derive-to/dashboards-core";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type DashboardsClient, DashboardsError, DashboardsProvider, useDraft } from "../src/index";
import { doc, fakeClient } from "./fake";
import { draftClient } from "./fake-draft";

afterEach(cleanup);
beforeEach(() => {
	localStorage.clear();
});

/** A server that keeps one draft: it knows a command it has, and refuses an old revision. */
function server(start: Doc = doc) {
	const state = { doc: start, revision: 0, generation: 1, seen: new Set<string>(), online: true };
	const applied: CommandBody[] = [];
	const draft = (): DraftResponse => ({
		dashboardId: "d",
		authorId: "u1",
		generation: state.generation,
		revision: state.revision,
		baseVersion: 1,
		doc: state.doc,
		changes: diffDocs(start, state.doc),
		steps: state.revision,
	});
	const change = (commands: readonly CommandBody[]) => {
		const next = reduceAll(state.doc, commands);
		if (!next.ok)
			throw new DashboardsError(422, { code: "COMMAND_REFUSED", message: next.issue.message });
		state.doc = next.doc;
		state.revision += 1;
		applied.push(...commands);
	};
	const reach = async () => {
		await Promise.resolve();
		if (!state.online) throw new TypeError("offline");
	};
	/** Set, the next write is saved and its answer lost. */
	const lose = { next: false };
	const client: DashboardsClient = {
		...fakeClient([]),
		startDraft: async () => {
			await reach();
			return draft();
		},
		applyDraft: async (request) => {
			await reach();
			const fresh = request.commands.filter((c) => !state.seen.has(c.commandId));
			if (fresh.length > 0) {
				if (request.expectedRevision !== state.revision)
					throw new DashboardsError(409, { code: "DRAFT_CONFLICT", message: "moved" });
				change(fresh);
				for (const c of fresh) state.seen.add(c.commandId);
			}
			if (lose.next) {
				lose.next = false;
				throw new TypeError("lost");
			}
			return { draft: draft(), acknowledged: request.commands.map((c) => c.commandId) };
		},
	};
	return { client, state, applied, lose, change, reach };
}

function editor(made: ReturnType<typeof server>, viewerKey?: string) {
	const wrapper = ({ children }: { children: ReactNode }) => (
		<DashboardsProvider client={made.client} {...(viewerKey === undefined ? {} : { viewerKey })}>
			{children}
		</DashboardsProvider>
	);
	return renderHook(() => useDraft("d", () => {}), { wrapper });
}
const open = async (made: ReturnType<typeof server>, viewerKey?: string) => {
	const hook = editor(made, viewerKey);
	await act(async () => {
		await hook.result.current.start();
	});
	return hook.result;
};
const title = (id: string, to: string): CommandBody => ({ type: "widget.update", id, title: to });
const titleOf = (d: Doc | undefined, id: string) => d?.widgets[id]?.title;

describe("saving edits", () => {
	it("draws typing at once and sends a run of it as one edit when it pauses", async () => {
		const made = server();
		const edit = await open(made);
		act(() => {
			for (const word of ["O", "On", "One"]) edit.current.type([title("open", word)], "typing:1");
		});
		expect(titleOf(edit.current.draft?.doc, "open")).toBe("One");
		expect(edit.current.unsent).toBe(true);
		expect(made.applied).toEqual([]);
		await waitFor(() => {
			expect(edit.current.unsent).toBe(false);
		});
		expect(made.applied).toMatchObject([{ title: "One" }]);
	});

	it("keeps edits through a lost connection and sends them once, in order, when it is back", async () => {
		const made = server();
		const edit = await open(made);
		made.state.online = false;
		await act(async () => {
			await edit.current.apply([title("open", "First")]);
		});
		expect(edit.current.retrying).toBe(true);
		act(() => {
			edit.current.type([title("revenue", "Second")], "typing:1");
		});
		expect(titleOf(edit.current.draft?.doc, "open")).toBe("First");
		expect(titleOf(edit.current.draft?.doc, "revenue")).toBe("Second");
		made.state.online = true;
		await act(async () => {
			globalThis.dispatchEvent(new Event("online"));
			await Promise.resolve();
		});
		await waitFor(() => {
			expect(edit.current.unsent).toBe(false);
		});
		expect(made.applied).toMatchObject([{ title: "First" }, { title: "Second" }]);
	});

	it("is done at once with a save that changes nothing, and sends nothing", async () => {
		const made = server();
		const edit = await open(made);
		let done = 0;
		await act(async () => {
			await edit.current.apply([], () => {
				done += 1;
			});
		});
		expect(done).toBe(1);
		expect(made.applied).toEqual([]);
		expect(made.state.revision).toBe(0);
	});

	it("counts an edit once when it was saved and its answer lost", async () => {
		const made = server();
		const edit = await open(made);
		made.lose.next = true;
		await act(async () => {
			await edit.current.apply([title("open", "Once")]);
		});
		expect(edit.current.retrying).toBe(true);
		await act(async () => {
			await edit.current.retryApply();
		});
		expect(made.applied).toHaveLength(1);
		expect(edit.current.retrying).toBe(false);
		expect(edit.current.draft?.revision).toBe(1);
	});

	it("makes an edit again when the draft moved on elsewhere and changed something else", async () => {
		const made = server();
		const edit = await open(made);
		made.change([title("revenue", "Theirs")]);
		await act(async () => {
			expect(await edit.current.apply([title("open", "Mine")])).toBe(true);
		});
		expect(titleOf(made.state.doc, "open")).toBe("Mine");
		expect(titleOf(edit.current.draft?.doc, "revenue")).toBe("Theirs");
	});

	it.each([
		["keeps this one", "retryApply", "Mine"],
		["keeps the other", "giveUp", "Theirs"],
	] as const)("asks when both changed the same thing, and %s", async (_said, answer, left) => {
		const made = server();
		const edit = await open(made);
		made.change([title("open", "Theirs")]);
		await act(async () => {
			await edit.current.apply([title("open", "Mine")]);
		});
		expect(edit.current.asking).toBe("both");
		expect(titleOf(made.state.doc, "open")).toBe("Theirs");
		await act(async () => {
			await edit.current[answer]();
		});
		expect(edit.current.asking).toBeUndefined();
		expect(edit.current.unsent).toBe(false);
		expect(titleOf(edit.current.draft?.doc, "open")).toBe(left);
		expect(titleOf(made.state.doc, "open")).toBe(left);
	});

	it("drops an edit the server refuses for what it says, and goes on", async () => {
		const made = server();
		const edit = await open(made);
		await act(async () => {
			expect(await edit.current.apply([title("gone", "x")])).toBe(false);
		});
		expect(edit.current.unsent).toBe(false);
		expect(edit.current.error).toBeTruthy();
		await act(async () => {
			expect(await edit.current.apply([title("open", "Next")])).toBe(true);
		});
	});

	it("brings back what a closed page had not sent, for the same viewer and draft only", async () => {
		const made = server();
		const first = editor(made, "ana");
		await act(async () => {
			await first.result.current.start();
		});
		made.state.online = false;
		await act(async () => {
			await first.result.current.apply([title("open", "Kept")]);
		});
		first.unmount();
		made.state.online = true;
		const other = await open(made, "ben");
		expect(other.current.unsent).toBe(false);
		const again = await open(made, "ana");
		await waitFor(() => {
			expect(titleOf(made.state.doc, "open")).toBe("Kept");
		});
		expect(again.current.unsent).toBe(false);
		expect(made.applied).toHaveLength(1);
		expect(localStorage.length).toBe(0);
	});

	it("asks again after a reload about an edit of what was changed elsewhere, and sends it only on an answer", async () => {
		const made = server();
		const elsewhere = (to: string) => {
			made.change([title("open", to)]);
		};
		const first = editor(made, "asked");
		await act(async () => {
			await first.result.current.start();
		});
		elsewhere("Theirs");
		await act(async () => {
			await first.result.current.apply([title("open", "Mine")]);
		});
		expect(first.result.current.asking).toBe("both");
		first.unmount();

		const again = editor(made, "asked");
		await act(async () => {
			await again.result.current.start();
		});
		await waitFor(() => {
			expect(again.result.current.asking).toBe("both");
		});
		expect(titleOf(made.state.doc, "open")).toBe("Theirs");
		await act(async () => {
			await again.result.current.retryApply();
		});
		expect(titleOf(made.state.doc, "open")).toBe("Mine");
		expect(again.result.current.unsent).toBe(false);
	});

	it("takes a step back once when Undo's answer is lost, and offers to send it again", async () => {
		const made = server();
		const before = made.state.doc;
		let calls = 0;
		let steps = () => made.state.revision;
		made.client.undoDraft = async () => {
			await made.reach();
			calls += 1;
			steps = () => 0;
			made.state.doc = before;
			made.state.revision += 1;
			throw new TypeError("lost");
		};
		const startDraft = made.client.startDraft.bind(made.client);
		made.client.startDraft = async (id) => ({
			...(await startDraft(id)),
			steps: steps(),
		});
		const edit = await open(made);
		await act(async () => {
			await edit.current.apply([title("open", "New")]);
			await edit.current.undo();
		});
		expect(edit.current.retrying).toBe(true);
		await act(async () => {
			await edit.current.retryApply();
		});
		expect(calls).toBe(1);
		expect(edit.current.retrying).toBe(false);
		expect(titleOf(edit.current.draft?.doc, "open")).toBe(titleOf(before, "open"));
		await act(async () => {
			await edit.current.redo();
		});
		expect(titleOf(edit.current.draft?.doc, "open")).toBe("New");
	});

	it("redoes what Undo is still taking back", async () => {
		const { client } = draftClient();
		const { result } = renderHook(() => useDraft("quick", () => {}), {
			wrapper: ({ children }: { children: ReactNode }) => (
				<DashboardsProvider client={client}>{children}</DashboardsProvider>
			),
		});
		await act(async () => {
			await result.current.start();
			await result.current.apply([title("open", "One")]);
			await result.current.apply([title("open", "Two")]);
		});
		await act(async () => {
			const { undo, redo } = result.current;
			await Promise.all([undo(1), undo(1), redo(), redo()]);
		});
		expect(titleOf(result.current.draft?.doc, "open")).toBe("Two");
		expect(result.current.canRedo).toBe(false);
	});

	it("redoes after a reload what Undo took back, and nothing once the draft was changed", async () => {
		const { client } = draftClient();
		const reopened = async () => {
			const wrapper = ({ children }: { children: ReactNode }) => (
				<DashboardsProvider client={client} viewerKey="redo">
					{children}
				</DashboardsProvider>
			);
			const hook = renderHook(() => useDraft("redone", () => {}), { wrapper });
			await act(async () => {
				await hook.result.current.start();
			});
			return hook;
		};
		const first = await reopened();
		await act(async () => {
			await first.result.current.apply([title("open", "One")]);
			await first.result.current.apply([title("open", "Two")]);
			await first.result.current.undo(1);
			await first.result.current.undo(1);
		});
		first.unmount();
		const second = await reopened();
		await act(async () => {
			await second.result.current.redo();
		});
		expect(titleOf(second.result.current.draft?.doc, "open")).toBe("One");
		second.unmount();
		const third = await reopened();
		expect(third.result.current.canRedo).toBe(true);
		await act(async () => {
			await third.result.current.apply([title("open", "Three")]);
		});
		third.unmount();
		expect((await reopened()).result.current.canRedo).toBe(false);
	});

	it("sends what was made while a publish was on its way to the next draft", async () => {
		const made = server();
		const answer = Promise.withResolvers<void>();
		made.client.publishDraft = async () => {
			await answer.promise;
			made.state.generation += 1;
			return { dashboardId: "d", version: 2 };
		};
		const result = await open(made);
		await act(async () => {
			const published = result.current.publish({ head: 1, revision: 0, changes: [] });
			result.current.type([title("open", "Later")], "title");
			answer.resolve();
			await published;
		});
		await waitFor(() => {
			expect(made.applied).toMatchObject([title("open", "Later")]);
			expect(result.current.draft?.generation).toBe(2);
		});
	});

	it("redoes what Undo took back of what was just published", async () => {
		const made = server();
		made.client.publishDraft = () => {
			made.state.generation += 1;
			return Promise.resolve({ dashboardId: "d", version: 2 });
		};
		made.client.undoDraft = async () => {
			made.change([title("open", "Before")]);
			return {
				draft: await made.client.startDraft("d"),
				undone: [title("open", "Published")],
			};
		};
		const result = await open(made);
		await act(async () => {
			await result.current.apply([title("open", "Published")]);
			await result.current.publish({ head: 1, revision: 1, changes: [] });
		});
		await act(async () => {
			await result.current.undo();
		});
		expect(titleOf(result.current.draft?.doc, "open")).toBe("Before");
		await act(async () => {
			await result.current.redo();
		});
		expect(titleOf(result.current.draft?.doc, "open")).toBe("Published");
	});

	it("leaves out what was typed for a draft that has closed since", async () => {
		const made = server();
		const first = editor(made, "ana");
		await act(async () => {
			await first.result.current.start();
		});
		made.state.online = false;
		await act(async () => {
			await first.result.current.apply([title("open", "Old")]);
		});
		first.unmount();
		made.state.online = true;
		made.state.generation = 2;
		await open(made, "ana");
		expect(made.applied).toEqual([]);
		expect(localStorage.length).toBe(0);
	});
});
