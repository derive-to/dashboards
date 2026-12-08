// A host's look, for a page it shows in a sandboxed frame. The frame shares no stylesheet with
// the host around it, so the look is read off the host's own page and handed over as an MCP
// Apps host context, which open-artifact's reader takes as `hostContext`.

/**
 * The MCP Apps style names a look is carried by, and the kit's token each takes its value
 * from. The names are that protocol's own: a host context with any other name in its
 * variables is refused whole, and the page in the frame then never connects.
 */
const CARRIED = {
	"--color-background-primary": "--dd-bg",
	"--color-background-secondary": "--dd-surface",
	"--color-text-primary": "--dd-ink",
	"--color-text-secondary": "--dd-muted",
	"--color-border-primary": "--dd-line",
	"--color-ring-primary": "--dd-primary",
	"--color-text-danger": "--dd-danger",
	"--color-text-success": "--dd-good",
	"--color-text-warning": "--dd-warn",
	"--font-sans": "--dd-font",
	"--border-radius-md": "--dd-radius",
} as const;

type Carried = keyof typeof CARRIED;

/** A look as an MCP Apps host context: light or dark, the protocol's variables, and a stylesheet. */
export type HostLook = {
	theme: "light" | "dark";
	styles: {
		variables: { [Name in Carried]?: string };
		/**
		 * The kit's own tokens as a `:root` rule. The protocol means this field for font faces; it
		 * is the one stylesheet a host can hand a page, and the page adds it as it is.
		 */
		css: { fonts: string };
	};
};

const TOKEN = "--dd-";

/** A rule's own declarations, where it has any: a style rule's. */
const styleOf = (rule: CSSRule): CSSStyleDeclaration | undefined =>
	"style" in rule && typeof rule.style === "object" && rule.style !== null
		? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a rule's `style` is its declarations, in every browser; named without the class, which not every DOM has as a global
			(rule.style as CSSStyleDeclaration)
		: undefined;

/** The rules inside a rule, where it holds any: a layer's, a media query's. */
const innerOf = (rule: CSSRule): CSSRuleList | undefined =>
	"cssRules" in rule && typeof rule.cssRules === "object" && rule.cssRules !== null
		? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as `style` above
			(rule.cssRules as CSSRuleList)
		: undefined;

/** Every kit token a list of rules declares, in rules inside rules too. */
function* declared(rules: CSSRuleList): Generator<string> {
	for (const rule of rules) {
		const style = styleOf(rule);
		for (let i = 0; i < (style?.length ?? 0); i += 1) {
			const name = style?.item(i) ?? "";
			if (name.startsWith(TOKEN)) yield name;
		}
		const inner = innerOf(rule);
		if (inner !== undefined) yield* declared(inner);
	}
}

/** A stylesheet's rules; none for one from another origin, which a page may not read. */
function rulesOf(sheet: CSSStyleSheet): CSSRuleList | undefined {
	try {
		return sheet.cssRules;
	} catch {
		return undefined;
	}
}

/** Every kit token the document's stylesheets declare anywhere. */
function tokensOf(sheets: StyleSheetList): Set<string> {
	const names = new Set<string>();
	for (const sheet of sheets) {
		const rules = rulesOf(sheet);
		if (rules !== undefined) for (const name of declared(rules)) names.add(name);
	}
	return names;
}

/**
 * The look an element wears now, to hand a framed data page: each kit token (`--dd-*`) that
 * has a value there, as the value it computes to, and the MCP Apps variables the frame's own
 * parts read. Pass it again whenever the look changes: another theme, light to dark.
 */
export function hostLook(
	theme: "light" | "dark",
	from: Element = document.documentElement,
): HostLook {
	const computed = getComputedStyle(from);
	const worn = (name: string) => computed.getPropertyValue(name).trim();
	const variables: HostLook["styles"]["variables"] = {};
	for (const [name, token] of Object.entries(CARRIED)) {
		const value = worn(token);
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a key of CARRIED, which Object.entries widens to string
		if (value !== "") variables[name as Carried] = value;
	}
	const own = [...tokensOf(from.ownerDocument.styleSheets)]
		.toSorted()
		.flatMap((name) => (worn(name) === "" ? [] : [`${name}:${worn(name)}`]));
	return { theme, styles: { variables, css: { fonts: `:root{${own.join(";")}}` } } };
}
