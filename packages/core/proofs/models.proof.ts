import { describe, expect, it } from "vitest";
import { mutate, runModel, specSource } from "./spec";

/**
 * The state machines in /specs, explored state by state with their own `.cfg`: every
 * reachable state keeps every invariant, and every step every action property. Each spec
 * also has mutants: the guard the code relies on, taken out. A mutant must fail with the
 * promise it breaks, so a pass is not a pass of a model too loose to fail.
 *
 * Light bounds run with every test run, in about a second. SPECS=heavy also runs the larger
 * bounds (`pnpm --filter @derive-to/dashboards-core test:specs:heavy`, about 10 s and 3 GB):
 * CI runs them in a job of their own that reports but does not block.
 */
const HEAVY = process.env.SPECS === "heavy";
const passes = (spec: string, config = spec) => {
	const result = runModel(spec, config);
	return { status: result.status, explored: result.distinct > 0 };
};
const breaks = (
	spec: string,
	config: string,
	replacements: readonly (readonly [string, string])[],
) => {
	const result = runModel(spec, config, mutate(specSource(spec), replacements));
	return { status: result.status, name: result.name };
};

describe("totals and Other (specs/Levels.tla)", () => {
	it("partition the rows, and add up to the total", () => {
		expect(runModel("Levels", "Levels").status).toBe("ok");
	});

	it("fails when Other drops a row", () => {
		const result = runModel(
			"Levels",
			"Levels",
			mutate(specSource("Levels"), [
				["LAMBDA r : r.id \\notin keep", "LAMBDA r : r.id \\notin keep /\\ r.value /= 0"],
			]),
		);
		expect(result.status).toBe("assumption");
	});
});

describe("the dashboard document under any edits (specs/Document.tla)", () => {
	it("keeps the layout inside the widgets, widgets distinct, and the lock to lock commands", () => {
		expect(passes("Document")).toEqual({ status: "ok", explored: true });
	});

	it("fails when an add does not refuse a widget id already there", () => {
		expect(
			breaks("Document", "Document", [
				['c.type = "widget.add" -> Contains(d.widgets, c.id)', 'c.type = "widget.add" -> FALSE'],
			]),
		).toEqual({ status: "invariant", name: "WidgetsDistinct" });
	});

	it("fails when a remove leaves the widget in the layout", () => {
		expect(
			breaks("Document", "Document", [["!.layout = Remove(@, c.id),", "!.layout = @,"]]),
		).toEqual({ status: "invariant", name: "LayoutWithinWidgets" });
	});

	it("fails when a remove leaves behind what an app keeps about the widget", () => {
		expect(
			breaks("Document", "Document", [["!.notes = Remove(@, c.id)]", "!.notes = @]"]]),
		).toEqual({ status: "invariant", name: "NotesWithinWidgets" });
	});

	it("fails when arranging a tab leaves a widget where it was too", () => {
		expect(
			breaks("Document", "Document", [
				["!.layout = <<c.id>> \\o Remove(@, c.id)]", "!.layout = <<c.id>> \\o @]"],
			]),
		).toEqual({ status: "invariant", name: "LayoutDistinct" });
	});
});

describe("publishing under retries, lost replies and other authors (specs/Publish.tla)", () => {
	it("keeps every promise with two authors, two drafts each and edits from another tab", () => {
		expect(passes("Publish")).toEqual({ status: "ok", explored: true });
	});

	it("keeps every promise when one request is in flight twice", () => {
		expect(passes("Publish", "PublishOverlap")).toEqual({ status: "ok", explored: true });
	});

	it("fails without the head check and the unique version number", () => {
		expect(
			breaks("Publish", "Publish", [
				["ELSE IF head /= s.h", "ELSE IF FALSE"],
				["takenN == \\E v \\in versions : v.n = s.h + 1", "takenN == FALSE"],
			]),
		).toEqual({ status: "invariant", name: "HeadIsNewest" });
	});

	it("fails without the lookup of the version a retry already made", () => {
		expect(
			breaks("Publish", "PublishOverlap", [
				["!.mine = {v \\in versions : v.a = s.a /\\ v.r = s.r}", "!.mine = {}"],
			]),
		).toEqual({ status: "invariant", name: "AnswerIsTrue" });
	});

	it("fails without the draft revision check", () => {
		expect(breaks("Publish", "Publish", [["ELSE IF draft[s.a] /= d", "ELSE IF FALSE"]])).toEqual({
			status: "invariant",
			name: "PublishedWhatWasEdited",
		});
	});
});

describe("one draft under tabs, retries, undo, discard and reopening (specs/Drafts.tla)", () => {
	it("keeps the draft its commands replayed, each once, and every answer true", () => {
		expect(passes("Drafts")).toEqual({ status: "ok", explored: true });
	});

	it("fails without the lookup of the commands a retry already applied", () => {
		expect(breaks("Drafts", "Drafts", [["ELSE IF known THEN", "ELSE IF FALSE THEN"]])).toEqual({
			status: "invariant",
			name: "AnswerIsTrue",
		});
	});

	it("fails without the generation check", () => {
		expect(breaks("Drafts", "Drafts", [["IF ~open \\/ g /= gen THEN", "IF ~open THEN"]])).toEqual({
			status: "invariant",
			name: "NoEditFromAnEarlierDraft",
		});
	});

	it("fails without the revision check", () => {
		expect(breaks("Drafts", "Drafts", [["ELSE IF rev /= r THEN", "ELSE IF FALSE THEN"]])).toEqual({
			status: "invariant",
			name: "BuiltOnWhatItSaw",
		});
	});

	it("fails when undo keeps the commands it stepped back", () => {
		expect(breaks("Drafts", "Drafts", [["/\\ kept' = remaining", "/\\ kept' = kept"]])).toEqual({
			status: "invariant",
			name: "DocIsReplay",
		});
	});

	it("fails when an edit goes on with a step that is not the last", () => {
		expect(
			breaks("Drafts", "Drafts", [
				["THEN kept[Len(kept)].s ELSE rev + 1", "THEN kept[1].s ELSE rev + 1"],
			]),
		).toEqual({ status: "invariant", name: "StepsInOrder" });
	});

	it("fails when discard keeps the draft's commands", () => {
		expect(breaks("Drafts", "Drafts", [["/\\ kept' = <<>>", "/\\ kept' = kept"]])).toEqual({
			status: "invariant",
			name: "DocIsReplay",
		});
	});
});

describe("a dashboard kept in step with the host's own copy (specs/Mirror.tla)", () => {
	it("shows every save on both sides, whichever made it", () => {
		expect(passes("Mirror")).toEqual({ status: "ok", explored: true });
	});

	it("fails when a read does not take the copy's saves in first", () => {
		expect(
			breaks("Mirror", "Mirror", [["Read == IF Moved THEN WithCopy ELSE doc", "Read == doc"]]),
		).toEqual({ status: "invariant", name: "LibraryReadsEverySave" });
	});

	it("fails when a save does not look again once it has the lock", () => {
		expect(breaks("Mirror", "Mirror", [["    /\\ ~Moved\n", ""]])).toMatchObject({
			status: "invariant",
		});
	});

	it("fails when a save does not write the copy", () => {
		expect(
			breaks("Mirror", "Mirror", [["    /\\ copy' = Part(doc')\n", "    /\\ copy' = copy\n"]]),
		).toEqual({ status: "invariant", name: "HostReadsEverySave" });
	});

	it("fails when the copy is taken in whole, over what only the library has", () => {
		expect(
			breaks("Mirror", "Mirror", [
				[
					"IF f \\in Shared /\\ copy[f] /= taken[f] THEN copy[f] ELSE doc[f]",
					"IF f \\in Shared THEN copy[f] ELSE 0",
				],
			]),
		).toEqual({ status: "invariant", name: "LibraryReadsEverySave" });
	});
});

describe("a request's batched reads (specs/ReadBatch.tla)", () => {
	it("settles each read once, by itself, and never stalls, under every order", () => {
		expect(passes("ReadBatch")).toEqual({ status: "ok", explored: true });
	});

	it("fails to settle every read when a read sent to the host is not bounded by its deadline", () => {
		expect(
			breaks("ReadBatch", "ReadBatch", [
				[
					'/\\ st[r] \\in {"queued", "sent", "rerun", "direct"}',
					'/\\ st[r] \\in {"queued", "rerun", "direct"}',
				],
			]),
		).toMatchObject({ status: "liveness" });
	});

	it("fails when a merged read's failure fails its reads instead of asking each alone", () => {
		expect(
			breaks("ReadBatch", "ReadBatch", [
				['IF Cardinality(g) > 1 \\/ kind = "whole"', 'IF kind = "whole"'],
			]),
		).toEqual({ status: "invariant", name: "NoInnocentFailure" });
	});

	it("fails when the stream's end leaves what is queued unsent", () => {
		expect(
			breaks("ReadBatch", "ReadBatch", [
				[
					"/\\ st' = [r \\in Reads |-> IF r \\in Queued THEN \"sent\" ELSE st[r]]\n    /\\ group' = [r \\in Reads |-> IF r \\in Queued THEN CHOOSE",
					"/\\ st' = st\n    /\\ group' = [r \\in Reads |-> IF FALSE THEN CHOOSE",
				],
			]),
		).toEqual({ status: "invariant", name: "NothingQueuedAfterClose" });
	});

	it("fails when the stream's end stops a read in flight", () => {
		expect(
			breaks("ReadBatch", "ReadBatch", [
				[
					'/\\ st\' = [r \\in Reads |-> IF r \\in Queued THEN "sent" ELSE st[r]]\n',
					'/\\ st\' = [r \\in Reads |-> IF r \\in Queued THEN "sent" ELSE IF st[r] = "sent" THEN "failed" ELSE st[r]]\n    /\\ by\' = [r \\in Reads |-> IF st[r] = "sent" THEN "abort" ELSE by[r]]\n    /\\ settles\' = [r \\in Reads |-> IF st[r] = "sent" THEN settles[r] + 1 ELSE settles[r]]\n',
				],
				[
					"/\\ UNCHANGED <<by, reruns, settles, aborted, stopper>>\n\n\\* The request went away",
					"/\\ UNCHANGED <<reruns, aborted, stopper>>\n\n\\* The request went away",
				],
			]),
		).toEqual({ status: "invariant", name: "AbortOnlyByStop" });
	});

	it("fails to settle every read when the stream's end loses what is queued", () => {
		expect(
			breaks("ReadBatch", "ReadBatch", [
				[
					"/\\ st' = [r \\in Reads |-> IF r \\in Queued THEN \"sent\" ELSE st[r]]\n    /\\ group' = [r \\in Reads |-> IF r \\in Queued THEN CHOOSE",
					"/\\ st' = [r \\in Reads |-> IF r \\in Queued THEN \"lost\" ELSE st[r]]\n    /\\ group' = [r \\in Reads |-> IF r \\in Queued THEN CHOOSE",
				],
			]),
		).toMatchObject({ status: "liveness" });
	});

	it("fails when a read is asked alone again after its lone ask failed", () => {
		expect(
			breaks("ReadBatch", "ReadBatch", [
				[
					'RerunFail(r) == st[r] = "rerun" /\\ Settle(r, "failed", "rerun") /\\ UNCHANGED <<group, reruns, closed, aborted, stopper>>',
					'RerunFail(r) == st[r] = "rerun" /\\ reruns[r] < 3 /\\ reruns\' = [reruns EXCEPT ![r] = @ + 1] /\\ UNCHANGED <<st, by, settles, group, closed, aborted, stopper>>',
				],
			]),
		).toEqual({ status: "invariant", name: "OneRerun" });
	});

	it("fails when a group's answer settles a read its deadline already settled", () => {
		expect(
			breaks("ReadBatch", "ReadBatch", [
				[
					'st\' = [r \\in Reads |-> IF r \\in Live(g) THEN "done" ELSE st[r]]',
					'st\' = [r \\in Reads |-> IF r \\in g THEN "done" ELSE st[r]]',
				],
				[
					"settles' = [r \\in Reads |-> IF r \\in Live(g) THEN settles[r] + 1 ELSE settles[r]]\n    /\\ UNCHANGED <<by, group",
					"settles' = [r \\in Reads |-> IF r \\in g THEN settles[r] + 1 ELSE settles[r]]\n    /\\ UNCHANGED <<by, group",
				],
			]),
		).toEqual({ status: "invariant", name: "SettledOnce" });
	});

	it("fails when the abort leaves queued reads waiting", () => {
		const left = (field: string, value: string, rest: string) =>
			[
				`${field}' = [r \\in Reads |-> IF r \\in Unsettled THEN ${value} ELSE ${rest}]`,
				`${field}' = [r \\in Reads |-> IF r \\in Unsettled \\ Queued THEN ${value} ELSE ${rest}]`,
			] as const;
		expect(
			breaks("ReadBatch", "ReadBatch", [
				left("st", '"failed"', "st[r]"),
				left("by", '"abort"', "by[r]"),
				left("settles", "settles[r] + 1", "settles[r]"),
			]),
		).toEqual({ status: "invariant", name: "AbortStopsAll" });
	});

	it("fails when a cancel after the stream's end stops the reads still in flight", () => {
		expect(
			breaks("ReadBatch", "ReadBatch", [
				["Cancel == ~aborted /\\ ~closed /\\ StopAll", "Cancel == ~aborted /\\ StopAll"],
			]),
		).toEqual({ status: "invariant", name: "EndIsFinal" });
	});
});

describe("the slices a browser holds (specs/LocalSlices.tla)", () => {
	it("draws only from fresh slices of the shown scope, one read at a time, never re-asking a refusal", () => {
		expect(passes("LocalSlices")).toEqual({ status: "ok", explored: true });
	});

	it.each([
		[
			"a late reply of an ended read installs",
			[["    /\\ IF i /= flight\n", "    /\\ IF FALSE\n"]],
			"OneFlight",
		],
		[
			"a read for another tab is not ended when the shown tab is answered",
			[
				[
					"LET f == IF flight /= 0 /\\ reads[flight].d /= d THEN 0 ELSE flight\n           rs == IF flight /= 0 /\\ reads[flight].d /= d THEN Ended(reads, flight) ELSE reads",
					"LET f == flight\n           rs == reads",
				],
			],
			"KeepsShown",
		],
		[
			"a refused demand is asked again",
			[["\\/ refused = d \\/ Next0", "\\/ Next0"]],
			"RefusedNotAsked",
		],
		[
			"slices of another scope answer the shown one",
			[
				[
					"Ours(d) == held.id /= 0 /\\ held.d[1] = d[1] /\\ held.fresh",
					"Ours(d) == held.id /= 0 /\\ held.fresh",
				],
			],
			"DrawnOfScope",
		],
		[
			"slices past their age answer without being read again",
			[
				[
					"Ours(d) == held.id /= 0 /\\ held.d[1] = d[1] /\\ held.fresh",
					"Ours(d) == held.id /= 0 /\\ held.d[1] = d[1]",
				],
			],
			"DrawnFresh",
		],
		[
			"closing leaves a read under way",
			[
				[
					"    /\\ reads' = Ended(reads, flight)\n    /\\ flight' = 0",
					"    /\\ reads' = reads\n    /\\ flight' = flight",
				],
			],
			"StopEnds",
		],
	] as const)("fails when %s", (_, replacements, name) => {
		expect(breaks("LocalSlices", "LocalSlices", replacements)).toEqual({
			status: "invariant",
			name,
		});
	});
});

describe("a click on a tile answered in the browser (specs/LocalClick.tla)", () => {
	it("opens only on its own picks, keeps the local answer, and always ends", () => {
		expect(passes("LocalClick")).toEqual({ status: "ok", explored: true });
	});

	it.each([
		[
			"new picks keep a click on the old ones",
			[
				[
					"    /\\ asking' = IF local THEN None ELSE p\n    /\\ IF click /= None THEN Missed ELSE UNCHANGED <<click, waiting, said>>",
					"    /\\ asking' = IF local THEN None ELSE p\n    /\\ UNCHANGED <<click, waiting, said>>",
				],
			],
			"invariant",
			"OpensOnItsPicks",
		],
		[
			"a refusal of the tile asked for is drawn over the local answer",
			[
				[
					"    /\\ IF click /= None THEN Missed ELSE UNCHANGED <<click, waiting, said>>\n    /\\ UNCHANGED <<shown, drawn, opened>>",
					'    /\\ drawn\' = [by |-> "error", picks |-> asking]\n    /\\ IF click /= None THEN Missed ELSE UNCHANGED <<click, waiting, said>>\n    /\\ UNCHANGED <<shown, opened>>',
				],
			],
			"invariant",
			"LocalKept",
		],
		[
			"a dropped click leaves its tile busy",
			[
				[
					"click' = None /\\ waiting' = FALSE /\\ said' = said + 1",
					"click' = None /\\ waiting' = waiting /\\ said' = said + 1",
				],
			],
			"invariant",
			"BusyWhileWaiting",
		],
		[
			"closing the dashboard does not tell a click it ended",
			[
				[
					"    /\\ shown' = None /\\ asking' = None\n    /\\ IF click /= None THEN Missed ELSE UNCHANGED <<click, waiting, said>>",
					"    /\\ shown' = None /\\ asking' = None\n    /\\ UNCHANGED <<click, waiting, said>>",
				],
			],
			"liveness",
			"ClickEnds",
		],
	] as const)("fails when %s", (_, replacements, status, name) => {
		expect(breaks("LocalClick", "LocalClick", replacements)).toEqual({ status, name });
	});
});

describe("the tile queue with local answers (specs/LocalQueue.tla)", () => {
	it("keeps a refusal, draws nothing while checking or over the server, asks for no claimed tile, and settles", () => {
		expect(passes("LocalQueue")).toEqual({ status: "ok", explored: true });
	});

	it.each([
		[
			"a pass that ends after the dashboard was refused draws",
			[
				[
					'    /\\ IF d = demand /\\ board = "ok"\n       THEN LET new',
					"    /\\ IF d = demand\n       THEN LET new",
				],
				// Either guard keeps it: a refusal also shows on every tile, which the pass skips.
				['new == {t \\in A : shown[t] = "none"}', "new == A"],
			],
			"invariant",
			"RefusalStands",
		],
		[
			"a pass a later pick overtook draws",
			[
				[
					'    /\\ IF d = demand /\\ board = "ok"\n       THEN LET new',
					'    /\\ IF board = "ok"\n       THEN LET new',
				],
			],
			"invariant",
			"ClaimedNotAsked",
		],
		[
			"a pass draws a tile its slices did not claim",
			[["    /\\ ~checking => A \\subseteq claims[d]\n", ""]],
			"invariant",
			"LocalClaimed",
		],
		[
			"a tile the pass under way claims is asked of the server",
			[
				[
					"((d \\in pend /\\ t \\in mi[d]) => (~checking /\\ t \\notin cl[d]))}",
					"((d \\in pend /\\ t \\in mi[d]) => ~checking)}",
				],
			],
			"invariant",
			"ClaimedNotAsked",
		],
		[
			"a pass may answer a tile a kept stream still asks for",
			[['sh[t] = "none" /\\ <<ky[t], t>> \\notin asked}]', 'sh[t] = "none"}]']],
			"invariant",
			"ClaimedNotAsked",
		],
		[
			"a pass draws over, or holds to check, a tile the server answered while it ran",
			[['new == {t \\in A : shown[t] = "none"}', "new == A"]],
			"invariant",
			"HeldAwaited",
		],
		[
			"a pass draws a tile the server answered (no kept-stream rule, no answered check)",
			[
				['sh[t] = "none" /\\ <<ky[t], t>> \\notin asked}]', 'sh[t] = "none"}]'],
				['new == {t \\in A : shown[t] = "none"}', "new == A"],
				// Set aside the claim promise the first change breaks too, to see this one break.
				[
					'    (demand \\in pending /\\ board = "ok") =>\n        \\A t \\in miss[demand]',
					"    FALSE =>\n        \\A t \\in miss[demand]",
				],
			],
			"invariant",
			"NoLocalOverServer",
		],
		[
			"local answers are drawn while checking",
			[
				[
					"            IN /\\ shown' = sh\n               /\\ held'",
					"            IN /\\ shown' = [t \\in Tiles |-> IF t \\in new THEN \"local\" ELSE shown[t]]\n               /\\ held'",
				],
			],
			"invariant",
			"NoLocalWhileChecking",
		],
		[
			"a refused dashboard does not tell its held answers",
			[
				[
					"    /\\ asked' = {}\n    /\\ Refuse(Tiles)\n    /\\ UNCHANGED <<demand, checking, pending",
					"    /\\ asked' = {}\n    /\\ told' = told /\\ held' = held\n    /\\ UNCHANGED <<demand, checking, pending",
				],
			],
			"invariant",
			"HeldAwaited",
		],
		[
			"a held answer is kept after it is told",
			[["    /\\ held' = held \\ F", "    /\\ held' = held"]],
			"invariant",
			"HeldAwaited",
		],
		[
			"a held answer is told twice",
			[
				[
					"IF t \\in F /\\ t \\in held THEN told[t] + 1",
					"IF t \\in F /\\ t \\in held THEN told[t] + 2",
				],
			],
			"invariant",
			"ToldOnce",
		],
		[
			"a pass that ends keeps its claim",
			[
				["    /\\ pending' = pending \\ {d}\n", "    /\\ pending' = pending\n"],
				[
					"AskSome(asked, d, sh, key, pending \\ {d}, board, claims, miss)",
					"AskSome(asked, d, sh, key, pending, board, claims, miss)",
				],
			],
			"liveness",
			"Settles",
		],
	] as const)("fails when %s", (_, replacements, status, name) => {
		expect(breaks("LocalQueue", "LocalQueue", replacements)).toEqual({ status, name });
	});
});

describe.runIf(HEAVY)("publishing at heavy bounds (specs/Publish.tla)", () => {
	it("keeps every promise with two edits per draft, two drafts and two tries a transaction", () => {
		expect(passes("Publish", "PublishHeavy")).toEqual({ status: "ok", explored: true });
	});

	it("keeps every promise when two authors race and one request is in flight twice", () => {
		expect(passes("Publish", "PublishOverlapHeavy")).toEqual({ status: "ok", explored: true });
	});

	it("keeps the draft honest with four commands, three generations and five revisions", () => {
		expect(passes("Drafts", "DraftsHeavy")).toEqual({ status: "ok", explored: true });
	});

	it("holds slices honestly with four reads", () => {
		expect(passes("LocalSlices", "LocalSlicesHeavy")).toEqual({ status: "ok", explored: true });
	});

	it("queues two tiles honestly over two picks, keys kept or not", () => {
		expect(passes("LocalQueue", "LocalQueueHeavy")).toEqual({ status: "ok", explored: true });
	});
});
