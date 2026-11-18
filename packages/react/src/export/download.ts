// Hands the browser a text to save as a file. Nothing leaves the page: the file is made from
// the answer the tile already holds.

/** The most characters of a title a file's name keeps: every file system takes a name this long. */
const NAME_ROOM = 120;

/**
 * A file's name from a tile's title: its letters, digits and plain marks, with the ending
 * given. It never begins with a point (such a file is hidden) and is cut to a length every
 * file system takes; "data" for a title that leaves nothing.
 */
export function fileName(title: string, ending: string): string {
	const base = title
		.replaceAll(/[^\p{L}\p{N} _.-]+/gu, " ")
		.replaceAll(/\s+/gu, " ")
		.replace(/^[. ]+/u, "")
		.slice(0, NAME_ROOM)
		.trim();
	return `${base === "" ? "data" : base}.${ending}`;
}

/** The byte order mark: with it first, a spreadsheet reads the file as UTF-8. */
const BYTE_ORDER_MARK = "\uFEFF";

/** How long the browser is given to start a save before the file's address is let go. */
const SAVE_STARTS_MS = 1000;

/** Saves a text as a file of a type, under a name. */
export function download(name: string, text: string, type: string): void {
	const url = URL.createObjectURL(new Blob([BYTE_ORDER_MARK, text], { type }));
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	document.body.append(link);
	link.click();
	link.remove();
	// Some browsers start the save a moment after the click: the address must still stand then.
	setTimeout(() => {
		URL.revokeObjectURL(url);
	}, SAVE_STARTS_MS);
}
