import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abortReason, atDeadline, bounded, boundedCall } from "../src/bounded";
import { readAdmission } from "../src/read-admission";

// A deadline a timer cannot hold (none, NaN, or past about 24.8 days) sets no timer: before,
// setTimeout fired such a timer at once and a read with no deadline timed out a millisecond in.

const never = () =>
	new Promise<never>(() => {
		// Never settles.
	});
const LONG = 2_147_483_647;

/** An admission of one read at a time. */
function oneAtATime() {
	const admit = readAdmission(1);
	if (admit === undefined) throw new Error("No admission.");
	return admit;
}

describe("a deadline", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
		vi.setSystemTime(0);
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("fires at its deadline, far ones too, and never with no deadline to speak of", async () => {
		const fired: string[] = [];
		atDeadline(5, () => {
			fired.push(`soon at ${String(Date.now())}`);
		});
		// Past what one timer holds: kept by waiting in steps.
		atDeadline(LONG + 10, () => {
			fired.push(`far at ${String(Date.now())}`);
		});
		for (const deadline of [Number.POSITIVE_INFINITY, Number.NaN])
			atDeadline(deadline, () => {
				fired.push("never");
			});
		const stopped = atDeadline(7, () => {
			fired.push("stopped");
		});
		stopped();
		await vi.advanceTimersByTimeAsync(LONG);
		expect(fired).toEqual(["soon at 5"]);
		await vi.advanceTimersByTimeAsync(20);
		expect(fired).toEqual(["soon at 5", `far at ${String(LONG + 10)}`]);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("stops work whose host aborted the signal while it started it", async () => {
		const request = new AbortController();
		const started = boundedCall(
			{ signal: request.signal, deadline: Number.POSITIVE_INFINITY },
			() => {
				request.abort(new Error("gone as it started"));
				return never();
			},
		);
		await expect(started).rejects.toThrow("gone as it started");
		const answered = new AbortController();
		const atOnce = boundedCall(
			{ signal: answered.signal, deadline: Number.POSITIVE_INFINITY },
			() => {
				answered.abort(new Error("gone, and answered at once"));
				return Promise.resolve("answer");
			},
		);
		await expect(atOnce).rejects.toThrow("gone, and answered at once");
	});

	it("bounds work at a finite deadline, and not at all with none", async () => {
		const signal = new AbortController().signal;
		const capped = bounded(never(), { signal, deadline: 5 });
		const open = bounded(never(), { signal, deadline: Number.POSITIVE_INFINITY });
		let openSettled = false;
		open.then(
			() => {
				openSettled = true;
				return null;
			},
			() => {
				openSettled = true;
				return null;
			},
		);
		const outcome = capped.then(
			() => "answered",
			(error: unknown) => error,
		);
		await vi.advanceTimersByTimeAsync(LONG);
		await expect(outcome).resolves.toMatchObject({ code: "QUERY_TIMEOUT" });
		expect(openSettled).toBe(false);
	});

	it("waits for a read admission with no deadline instead of timing it out", async () => {
		const signal = new AbortController().signal;
		const admit = oneAtATime();
		void admit({ signal, deadline: Number.POSITIVE_INFINITY }, never);
		let waited = "waiting";
		admit({ signal, deadline: Number.POSITIVE_INFINITY }, () => Promise.resolve("read")).then(
			() => {
				waited = "admitted";
				return null;
			},
			(error: unknown) => {
				waited = String(error);
				return null;
			},
		);
		await vi.advanceTimersByTimeAsync(1000);
		expect(waited).toBe("waiting");
	});
});

describe("an abort's reason", () => {
	it("is the request's Error, or an Error whose cause is what the request was aborted with", () => {
		const gone = new Error("gone");
		const withError = new AbortController();
		withError.abort(gone);
		expect(abortReason(withError.signal)).toBe(gone);
		const withText = new AbortController();
		withText.abort("the tab closed");
		expect(abortReason(withText.signal)).toMatchObject({
			message: "The request was aborted.",
			cause: "the tab closed",
		});
		expect(() => boundedCall({ signal: withText.signal, deadline: 10 }, never)).toThrow(
			"The request was aborted.",
		);
	});
});
