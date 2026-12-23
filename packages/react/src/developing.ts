/**
 * Whether this is a development build. A bundler writes `process.env.NODE_ENV` in as text (so it
 * is read as written here, not through `process`); a page with no `process` and no bundler is
 * taken for one in development.
 */
export function developing(): boolean {
	try {
		return process.env.NODE_ENV !== "production";
	} catch {
		return true;
	}
}
