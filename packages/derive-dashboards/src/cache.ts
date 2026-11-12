import {
	bindPolicy,
	canonical,
	type DashOptions,
	type Model,
	namedPolicy,
	type Principal,
	principalTenant,
	queryClosure,
	type SecondaryStorage,
	type SourceName,
	type WireQuery,
} from "@derive-dashboards/core";
import type { Answered } from "./execute";

/** Bumped when a change to the engine can change an answer, so old entries are never read. */
const ENGINE_VERSION = 1;
const MEMORY_ENTRIES = 1000;

/** The process's own storage when the host gives none: a bounded map, oldest entry out first. */
export function memoryStorage(limit = MEMORY_ENTRIES): SecondaryStorage {
	const entries = new Map<string, { value: string; expires: number }>();
	return {
		get(key) {
			const entry = entries.get(key);
			if (entry === undefined || entry.expires <= Date.now()) {
				entries.delete(key);
				return null;
			}
			return entry.value;
		},
		set(key, value, ttl) {
			entries.delete(key);
			entries.set(key, { value, expires: ttl === undefined ? Infinity : Date.now() + ttl * 1000 });
			const oldest = entries.keys().next();
			if (entries.size > limit && oldest.done !== true) entries.delete(oldest.value);
		},
		delete(key) {
			entries.delete(key);
		},
	};
}

export async function sha256(text: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The joins a source's rows are visible through: its tenant `via` and policy `via`. */
function viaJoins(def: Model["sources"][string]): string[] {
	const policy = def.policy;
	const policyVia = typeof policy === "object" && "via" in policy ? policy.via : [];
	return [
		...("via" in def.tenant ? [def.tenant.via] : []),
		...(typeof policyVia === "string" ? [policyVia] : policyVia),
	];
}

/** The parents a source's rows are visible through, all the way up. */
function viaParents(model: Model, source: SourceName, seen: Set<SourceName>): void {
	const def = model.sources[source];
	if (seen.has(source) || def === undefined) return;
	seen.add(source);
	for (const join of viaJoins(def)) {
		const to = def.joins?.[join]?.to;
		if (to !== undefined) viaParents(model, to, seen);
	}
}

/** Every source an answer can depend on: what the query reads, what its lock and required filters are on, and their via parents. */
export function manifest(model: Model, query: WireQuery, on: readonly SourceName[]): SourceName[] {
	const seen = new Set<SourceName>();
	for (const source of [...queryClosure(model, query).sources, ...on])
		viaParents(model, source, seen);
	return [...seen].toSorted();
}

/** Each source's bound row policy for this principal: two viewers share an entry only when every policy binds alike. */
function boundPolicies(model: Model, principal: Principal): Record<string, unknown> {
	return Object.fromEntries(
		Object.entries(model.sources).map(([name, def]): [string, unknown] => {
			const policy = def.policy;
			if (typeof policy === "object" && "via" in policy) return [name, "via"];
			const rules = typeof policy === "string" ? namedPolicy(model, policy) : policy;
			return [name, bindPolicy(rules, principal)];
		}),
	);
}

type Entry = { at: number; value: Answered };

/** What decides an answer, besides the rows: everything that goes into its cache key. */
type CacheKey = {
	principal: Principal;
	query: WireQuery;
	lock: unknown;
	required: unknown;
	calendar: unknown;
	maxRows: number;
	/** `now` floored to the quantum; only a relative range reads it. */
	now: number;
	/** The sources whose epochs the entry depends on. */
	sources: readonly SourceName[];
};

const epochKey = (tenant: Record<string, string>, source: string) =>
	`dd:epoch:${canonical(tenant)}:${source}`;

export type Cache = {
	answer(key: CacheKey, compute: () => Promise<Answered>): Promise<Answered>;
	/** Drops a tenant's cached answers that read any of `sources` (every source when absent). */
	invalidate(tenant: Record<string, string>, sources?: readonly SourceName[]): Promise<void>;
};

const marked = (value: Answered, cache: "hit" | "stale" | "miss"): Answered => ({
	...value,
	receipt: { ...value.receipt, cache, answeredBy: cache === "miss" ? "base" : "cache" },
});

/**
 * Answers keyed by everything that decides them. Each source's epoch is in the key, so a write
 * invalidates by bumping the epochs of the sources it changed; old entries are never read again
 * and expire on their own.
 */
class ResultCache implements Cache {
	readonly #options: DashOptions;
	readonly #ttl: number;
	readonly #stale: number;
	readonly #storage: SecondaryStorage;
	readonly #inFlight = new Map<string, Promise<Answered>>();
	readonly #modelHash: Promise<string>;

	constructor(options: DashOptions, cache: NonNullable<DashOptions["cache"]>) {
		this.#options = options;
		this.#ttl = cache.ttl ?? 60;
		this.#stale = cache.staleTtl ?? 0;
		this.#storage = options.secondaryStorage ?? memoryStorage();
		this.#modelHash = sha256(canonical(options.model));
	}

	async #keyOf(k: CacheKey): Promise<string> {
		const tenant = principalTenant(k.principal);
		const epochs = await Promise.all(
			k.sources.map(async (s) => (await this.#storage.get(epochKey(tenant, s))) ?? "0"),
		);
		const relative = k.query.time !== undefined && "last" in k.query.time.range;
		const parts = {
			v: ENGINE_VERSION,
			model: await this.#modelHash,
			tenant,
			policy: boundPolicies(this.#options.model, k.principal),
			query: k.query,
			lock: k.lock,
			required: k.required,
			calendar: k.calendar,
			maxRows: k.maxRows,
			...(relative ? { now: k.now } : {}),
			epochs: Object.fromEntries(k.sources.map((s, i) => [s, epochs[i]])),
		};
		return `dd:result:${await sha256(canonical(parts))}`;
	}

	/** Computes once per key at a time, stores the answer, and hands every waiter the same one. */
	#refresh(key: string, compute: () => Promise<Answered>): Promise<Answered> {
		const running = this.#inFlight.get(key);
		if (running !== undefined) return running;
		const task = (async () => {
			try {
				const value = await compute();
				const entry: Entry = { at: Date.now(), value };
				await this.#storage.set(key, JSON.stringify(entry), this.#ttl + this.#stale);
				return value;
			} finally {
				this.#inFlight.delete(key);
			}
		})();
		this.#inFlight.set(key, task);
		return task;
	}

	/** A stale answer's refresh runs where the host runs background work, and never fails a request. */
	#background(task: Promise<unknown>): void {
		const quiet = task.catch(() => null);
		this.#options.advanced?.backgroundTasks?.handler(quiet);
	}

	async answer(k: CacheKey, compute: () => Promise<Answered>): Promise<Answered> {
		const key = await this.#keyOf(k);
		const stored = await this.#storage.get(key);
		if (stored !== null) {
			// The cache holds only what this class wrote.
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion
			const entry = JSON.parse(stored) as Entry;
			const age = (Date.now() - entry.at) / 1000;
			if (age < this.#ttl) return marked(entry.value, "hit");
			if (age < this.#ttl + this.#stale) {
				this.#background(this.#refresh(key, compute));
				return marked(entry.value, "stale");
			}
		}
		return marked(await this.#refresh(key, compute), "miss");
	}

	async invalidate(tenant: Record<string, string>, sources?: readonly SourceName[]): Promise<void> {
		const names = sources ?? Object.keys(this.#options.model.sources);
		await Promise.all(
			names.map(async (s) => {
				const current = Number((await this.#storage.get(epochKey(tenant, s))) ?? "0");
				await this.#storage.set(epochKey(tenant, s), String(current + 1));
			}),
		);
	}
}

/** The result cache, or undefined when the host did not ask for one. */
export function createCache(options: DashOptions): Cache | undefined {
	return options.cache === undefined ? undefined : new ResultCache(options, options.cache);
}
