// The few pieces of SVG text every node is written with.

/** A number as SVG writes it: two decimals at most. */
export const round = (value: number) => String(Math.round(value * 100) / 100);

/** A text safe inside an element or an attribute. */
export const escapeText = (text: string) =>
	text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");

export type Attrs = Readonly<Record<string, string | number | undefined>>;

/** Attributes as text; one with no value is left out. */
export const attrs = (given: Attrs) =>
	Object.entries(given)
		.filter(([, value]) => value !== undefined)
		.map(([name, value]) => {
			const text = typeof value === "number" ? round(value) : escapeText(String(value));
			return ` ${name}="${text}"`;
		})
		.join("");
