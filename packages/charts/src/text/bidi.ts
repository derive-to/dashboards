// Which way a line of words reads. A chart sets a name beside numbers on one line (a node's
// value and share, a count after the names left out), and a name in a script read right to
// left would otherwise pull the numbers after it into its own order: "63 · 500 [name]%". So
// a name is set apart, in an isolate of its own whose way is its first letter's, and the
// numbers after it read left to right whatever the name holds.

/** Opens an isolate whose way is that of its first strong letter. */
const FIRST_STRONG = "⁨";
/** Closes the isolate opened last and still open. */
const CLOSE = "⁩";
/** What opens an isolate: left to right, right to left, or by the first strong letter. */
const OPENS = new Set(["⁦", "⁧", FIRST_STRONG]);

/**
 * A name set apart from what is beside it: in an isolate of its own, which closes after it
 * whatever marks the name holds. A close in the name with nothing of its own open would close
 * this isolate early, so it is left out (it does nothing where the name stands alone); an
 * isolate the name opens and does not close is closed here, before this one.
 */
export function isolated(name: string): string {
	let open = 0;
	const kept: string[] = [];
	for (const char of name) {
		if (char === CLOSE && open === 0) continue;
		if (char === CLOSE) open -= 1;
		if (OPENS.has(char)) open += 1;
		kept.push(char);
	}
	return `${FIRST_STRONG}${kept.join("")}${CLOSE.repeat(open)}${CLOSE}`;
}
