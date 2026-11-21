import { useSyncExternalStore } from "react";

// The time now, for what is written against it ("41 min. ago"). It is read only once the page
// is in the browser: a server does not know when its page will be read, so a server and the
// browser's first draw both get none, and agree. Then it is read again each minute, by one
// timer however many rows ask.

const EVERY = 60_000;

const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
/** The time as last read; none while nothing asks. */
let read: number | undefined;

function tick() {
	read = Date.now();
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	if (timer === undefined) {
		read = Date.now();
		timer = setInterval(tick, EVERY);
	}
	return () => {
		listeners.delete(listener);
		if (listeners.size > 0) return;
		clearInterval(timer);
		timer = undefined;
		read = undefined;
	};
}

const current = () => read;
/** Not read: a server, or a caller that asked for no clock. */
const NOT_READ: number | undefined = undefined;
const none = () => NOT_READ;
/** Nothing to listen to, for a caller that writes nothing against the time. */
const idle = () => () => {
	// No timer was asked for.
};

/**
 * The time now in milliseconds, read again each minute; undefined on a server and in the first
 * draw. A caller with nothing to write against it says so (`wanted: false`), and is never
 * drawn again for the clock.
 */
export const useNow = (wanted: boolean): number | undefined =>
	useSyncExternalStore(wanted ? subscribe : idle, wanted ? current : none, none);
