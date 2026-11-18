// Hands the browser a text to save as a file. Nothing leaves the page: the file is made from
// the answer the tile already holds.

/** A file's name from a tile's title: its letters, digits and plain marks, with the ending given; "data" for a title with none. */
export function fileName(title: string, ending: string): string {
	const base = title
		.replaceAll(/[^\p{L}\p{N} _.-]+/gu, " ")
		.replaceAll(/\s+/gu, " ")
		.trim();
	return `${base === "" ? "data" : base}.${ending}`;
}

/** Saves a text as a file of a type, under a name. The byte order mark lets a spreadsheet read it as UTF-8. */
export function download(name: string, text: string, type: string): void {
	const url = URL.createObjectURL(new Blob(["﻿", text], { type }));
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	document.body.append(link);
	link.click();
	link.remove();
	URL.revokeObjectURL(url);
}
