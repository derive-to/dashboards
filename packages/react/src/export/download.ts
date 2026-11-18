// Hands the browser a text to save as a file. Nothing leaves the page: the file is made from
// the answer the tile already holds.

/** The most characters of a title a file's name keeps: every file system takes a name this long. */
const NAME_ROOM = 120;

/** What no file system takes in a name: the marks a path is written with, and control characters. */
const REFUSED = /[\\/:*?"<>|\p{Cc}]+/gu;

/** The most bytes of a name before its ending: a file system that counts bytes takes 255 for the whole name. */
const NAME_BYTES = 240;

/** The names a file system keeps for its devices. It keeps them whatever follows a point after them ("nul.tar"). */
const DEVICE = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[\d¹²³])$/iu;

/** Whether a name is a device's: the part before its first point, less the spaces at its end. */
const isDevice = (name: string) => DEVICE.test((name.split(".")[0] ?? "").trimEnd());

/** A text as the characters a reader counts, so no letter is parted from its accent. */
function charactersOf(text: string): string[] {
	if (typeof Intl.Segmenter === "function") {
		const parts = new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text);
		return [...parts].map((part) => part.segment);
	}
	// A browser with no segmenter counts code points: no character is cut in half, though a letter may lose its accent at the cut.
	// oxlint-disable-next-line typescript/no-misused-spread -- the fallback where Intl.Segmenter is missing
	return [...text];
}

/** The start of a text: as many whole characters as fit `NAME_ROOM` characters and `NAME_BYTES` bytes. */
function startOf(text: string): string {
	const encoder = new TextEncoder();
	let bytes = 0;
	const kept = charactersOf(text)
		.slice(0, NAME_ROOM)
		.filter((character) => {
			bytes += encoder.encode(character).length;
			return bytes <= NAME_BYTES;
		});
	return kept.join("");
}

/**
 * A file's name from a tile's title, with the ending given: the title as it is written, less
 * only what a file system refuses. It never begins with a point (such a file is hidden) nor
 * ends with one, is not a device's name (a title of "CON" is saved as "_CON"), and is cut to
 * a length every file system takes; "data" for a title that leaves nothing.
 */
export function fileName(title: string, ending: string): string {
	const whole = title
		.normalize("NFC")
		.replaceAll(REFUSED, " ")
		.replaceAll(/\s+/gu, " ")
		.replace(/^[. ]+/u, "");
	const base = startOf(whole).replace(/[. ]+$/u, "");
	if (base === "") return `data.${ending}`;
	return `${isDevice(base) ? "_" : ""}${base}.${ending}`;
}

/** The byte order mark: with it first, a spreadsheet reads the file as UTF-8. */
const BYTE_ORDER_MARK = "\uFEFF";

/** How long the browser is given to start a save before the file's address is let go. */
const SAVE_STARTS_MS = 1000;

/** Saves a text as a file of a type, under a name. */
function download(name: string, text: string, type: string): void {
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

/**
 * Saves an answer as the CSV file a tile's button saves: named by a title, led by a byte
 * order mark, of the CSV type. `text` is the answer as `csvOf` writes it.
 */
export function downloadCsv(title: string, text: string): void {
	download(fileName(title, "csv"), text, "text/csv;charset=utf-8");
}
