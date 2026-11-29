// Which pictures a chart may draw. A picture's address comes from a host's data, and a picture
// is loaded by whoever opens the chart, so the rule is one a reader can check at a glance and is
// asked in both places an address passes: where a kind makes a picture a mark, and where a
// picture is written.

/**
 * Whether a picture's address is one a chart draws: one fetched over a secure connection
 * (`https:`), or one that holds the picture itself (`data:image/`). Any other is never drawn: a
 * script's, a file's, a page's own (`/logo.png`), or one sent in the clear. It is read as it is
 * written, with no space before it and in lower case, though a browser would read past both: a
 * rule that guesses what a browser does is one that can be got round.
 */
export const pictureAllowed = (href: string): boolean =>
	href.startsWith("https:") || href.startsWith("data:image/");
