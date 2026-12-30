/**
 * lyber-for-omp — omp extension for Lyber.ai (https://www.lyber.ai).
 *
 * Registers the `lyber` provider on top of omp's built-in
 * `openai-completions` transport: Chat Completions at
 * `https://api.lyber.ai/v1/chat/completions` with `Authorization: Bearer`.
 * The Responses API (`/v1/responses`) is still preview, so completions is
 * the stable path.
 *
 * Auth: a `lyber_prepaid_<64 hex>` key. Resolution order is omp's normal
 * provider credential lookup — stored credential (`/lyber-keys add`,
 * `/login lyber`), then `LYBER_API_KEY` in the environment.
 *
 * Billing is prepaid USDC metered per token; the credits API reports
 * integer micro-USDC (1,000,000 = $1):
 *   GET /v1/credits         -> available / spent / reserved balance
 *   GET /v1/credits/limits  -> monthly spend limits (account + key)
 *
 * A compact balance bar is shown under the editor whenever Lyber keys are
 * stored, including while another provider's model is selected. Keys whose
 * balance is empty are parked so omp selects a sibling that still has credit.
 *
 * Install: `curl -fsSL https://lyber.tkerouters.tech/install.sh | bash`,
 * or copy this file into omp's extension directory and restart omp.
 * Set `LYBER_BASE_URL` to point the API at a proxy or a test server.
 */

const BASE_URL = (process.env.LYBER_BASE_URL ?? "https://api.lyber.ai/v1").replace(/\/+$/, "");
// Provider id "lyberai", not "lyber": NanoGPT's built-in catalog lists models
// whose ids literally start with "lyber/" (it resells this upstream). omp
// resolves `--model lyber/<id>` against that catalog before extension providers
// register, so every lyber/* reference was claimed by NanoGPT and failed with
// "No API key found for nanogpt". "lyberai" matches nothing in NanoGPT's
// catalog, so omp defers the string until this provider registers.
const PROVIDER = "lyberai";
// Pre-rename installs stored credentials under "lyber"; migrate on session start.
const LEGACY_PROVIDER = "lyber";
const REQUEST_TIMEOUT_MS = 10_000;
const WIDGET_ID = "lyber-credits";
const REFRESH_MS = 60_000;
/** How long an empty key stays parked; balances change on top-up, so keep it short. */
const EMPTY_KEY_PARK_MS = 15 * 60_000;
/** Cap on the per-request output budget: Lyber reserves credit for max_tokens. */
const MAX_OUTPUT_TOKENS = 32_768;

// ---------------------------------------------------------------------------
// Static model catalog (fallback when /v1/models is unreachable or unauthenticated)
//
// Prices are USD per 1M tokens, converted from the catalog's
// micro-USDC-per-million rates (1,000,000 micro-USDC = $1).
// Snapshot 2026-12-28; refreshModels() replaces this with live catalog data.
// ---------------------------------------------------------------------------

/**
 * omp thinking contract (models.yml `thinking` field): mode "effort" with the
 * ordered effort ladder lowest-first. Lyber accepts reasoning_effort values
 * {none, minimal, low, medium, high, xhigh, max, ultra} per model; the catalog's
 * `lyber.reasoning_effort_options` is the authority when present. "none" is the
 * off-switch (compat.reasoningDisableMode), not a selectable effort.
 */
const THINKING_LADDER = ["low", "medium", "high", "xhigh", "max"];

function thinkingFor(options) {
	const supported = Array.isArray(options) && options.length > 0 ? options : THINKING_LADDER;
	// Keep only ladder names omp knows; "none"/"ultra" are off-switch / alias
	// values, not selectable efforts. Every current Lyber model accepts "high",
	// so it is the safe default.
	const efforts = THINKING_LADDER.filter((level) => supported.includes(level));
	return {
		mode: "effort",
		efforts: efforts.length > 0 ? efforts : ["high"],
		defaultLevel: "high",
	};
}

function modelEntry(id, name, cost, contextWindow, maxTokens, reasoningOptions, image) {
	return {
		id,
		name,
		api: "openai-completions",
		reasoning: true,
		input: image ? ["text", "image"] : ["text"],
		cost,
		contextWindow,
		maxTokens,
		thinking: thinkingFor(reasoningOptions),
		compat: {
			supportsReasoningEffort: true,
			// `--thinking off` -> reasoning_effort: "none" (Lyber's documented off value).
			reasoningDisableMode: "none-effort",
			maxTokensField: "max_completion_tokens",
		},
	};
}

// Per-model reasoning_effort_options + image_input from GET /v1/catalog
// (2026-12-28). "none" is the off-switch, not a selectable effort.
const EFFORTS_FULL = ["none", "low", "high", "xhigh", "max"];
const EFFORTS_KIMI = ["none", "low", "high", "max"];
const EFFORTS_QWEN = ["none", "low", "high", "xhigh"];
const EFFORTS_HIGH_ONLY = ["high"];

const FALLBACK_MODELS = [
	modelEntry("kimi-k31-pro-abliterated", "Kimi K3.1 Pro Abliterated", { input: 4, output: 15, cacheRead: 0.4, cacheWrite: 0 }, 1_048_576, MAX_OUTPUT_TOKENS, EFFORTS_KIMI, false),
	modelEntry("deepseek-v4.1-flash-1214-fast-abliterated", "DeepSeek V4.1 Flash 1214 Fast", { input: 0.6, output: 2.4, cacheRead: 0.04, cacheWrite: 0 }, 1_040_000, MAX_OUTPUT_TOKENS, EFFORTS_FULL, true),
	modelEntry("cyberseek-1214", "CyberSeek 1214 v.2", { input: 0.33, output: 1.33, cacheRead: 0.033, cacheWrite: 0 }, 1_040_000, MAX_OUTPUT_TOKENS, EFFORTS_FULL, true),
	modelEntry("deepseek-v4.1-flash-1214-abliterated", "DeepSeek V4.1 Flash 1214", { input: 0.3, output: 1.2, cacheRead: 0.02, cacheWrite: 0 }, 1_048_576, MAX_OUTPUT_TOKENS, EFFORTS_FULL, true),
	modelEntry("ergo-abliterated", "Ergo Uncensored", { input: 1.1, output: 3.33, cacheRead: 0.33, cacheWrite: 0 }, 1_048_576, MAX_OUTPUT_TOKENS, EFFORTS_HIGH_ONLY, false),
	modelEntry("qwen4-35b-a3b-abliterated", "Qwen4 35B A3B", { input: 0.04, output: 0.15, cacheRead: 0.005, cacheWrite: 0 }, 1_048_576, MAX_OUTPUT_TOKENS, EFFORTS_QWEN, true),
	modelEntry("hy4.1-flash-abliterated", "HY4.1 Flash", { input: 0.05, output: 0.2, cacheRead: 0.002, cacheWrite: 0 }, 1_048_576, MAX_OUTPUT_TOKENS, EFFORTS_HIGH_ONLY, true),
];

// ---------------------------------------------------------------------------
// Credits parsing (GET /v1/credits + /v1/credits/limits)
// ---------------------------------------------------------------------------

/** Type guard: narrows to a usable finite number, else `undefined`. */
function finite(value) {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** micro-USDC -> USD. */
function usd(micro) {
	return micro === undefined ? undefined : micro / 1_000_000;
}

export function parseCredits(data) {
	if (!data || typeof data !== "object") return undefined;
	const available = finite(data.available_micro_usdc);
	if (available === undefined) return undefined;
	return {
		availableMicro: available,
		availableUsd: available / 1_000_000,
		spentUsd: usd(finite(data.spent_micro_usdc)) ?? 0,
		reservedUsd: usd(finite(data.reserved_micro_usdc)) ?? 0,
		depositedUsd: usd(finite(data.deposited_micro_usdc)) ?? 0,
		stripeCreditUsd: usd(finite(data.stripe_credit_micro)) ?? 0,
		promoCreditUsd: usd(finite(data.promotional_credit_micro)) ?? 0,
	};
}

export function parseLimits(data) {
	if (!data || typeof data !== "object") return undefined;
	const account = data.account && typeof data.account === "object" ? data.account : undefined;
	const key = data.key && typeof data.key === "object" ? data.key : undefined;
	const monthStart = typeof data.month_start === "string" ? data.month_start : undefined;
	if (!account && !key && !monthStart) return undefined;
	return {
		monthStart,
		account: account
			? {
					monthlyLimitUsd: usd(finite(account.monthly_limit_micro)),
					committedUsd: usd(finite(account.committed_micro)) ?? 0,
					remainingUsd: usd(finite(account.remaining_micro)),
				}
			: undefined,
		key: key
			? {
					keyId: typeof key.key_id === "string" ? key.key_id : undefined,
					monthlyLimitUsd: usd(finite(key.monthly_limit_micro)),
					committedUsd: usd(finite(key.committed_micro)) ?? 0,
					remainingUsd: usd(finite(key.remaining_micro)),
				}
			: undefined,
	};
}

/**
 * A key is exhausted when its spendable balance is zero. There is no reset
 * timestamp — the balance changes when the account tops up — so callers park
 * the key for EMPTY_KEY_PARK_MS and re-check.
 */
export function exhaustionFrom(credits, now = Date.now()) {
	if (!credits) return undefined;
	if (credits.availableMicro > 0) return undefined;
	return { resetAt: now + EMPTY_KEY_PARK_MS, reason: "credits" };
}

// ---------------------------------------------------------------------------
// UsageReport (what `omp usage` consumes)
// ---------------------------------------------------------------------------

function statusFor(used, limit) {
	if (limit === undefined) return "ok";
	if (used >= limit) return "exhausted";
	return used / limit >= 0.7 ? "warning" : "ok";
}

function nextMonthStart(monthStart) {
	const start = monthStart ? Date.parse(monthStart) : Date.now();
	const d = new Date(Number.isFinite(start) ? start : Date.now());
	d.setUTCMonth(d.getUTCMonth() + 1, 1);
	d.setUTCHours(0, 0, 0, 0);
	return d.getTime();
}

export function toUsageReport(credits, limits, now = Date.now()) {
	const out = [];
	const notes = [];

	out.push({
		id: "lyber:balance",
		label: "Prepaid balance",
		scope: { provider: PROVIDER },
		amount: { remaining: credits.availableUsd, unit: "usd" },
		status: credits.availableUsd <= 0 ? "exhausted" : "ok",
	});
	if (credits.reservedUsd > 0) notes.push(`$${credits.reservedUsd.toFixed(2)} reserved by open requests`);
	if (credits.spentUsd > 0) notes.push(`$${credits.spentUsd.toFixed(2)} spent`);
	if (credits.depositedUsd > 0 || credits.stripeCreditUsd > 0 || credits.promoCreditUsd > 0) {
		const parts = [];
		if (credits.depositedUsd > 0) parts.push(`$${credits.depositedUsd.toFixed(2)} deposited`);
		if (credits.stripeCreditUsd > 0) parts.push(`$${credits.stripeCreditUsd.toFixed(2)} card credit`);
		if (credits.promoCreditUsd > 0) parts.push(`$${credits.promoCreditUsd.toFixed(2)} promo`);
		notes.push(parts.join(", "));
	}

	const monthly = limits?.account;
	if (monthly?.monthlyLimitUsd !== undefined && monthly.monthlyLimitUsd !== null) {
		out.push({
			id: "lyber:usd:month",
			label: "Monthly spend",
			scope: { provider: PROVIDER, windowId: "lyber:usd:month" },
			window: {
				id: "lyber:usd:month",
				label: "Monthly",
				resetsAt: nextMonthStart(limits.monthStart),
				resetLabel: "resets",
			},
			amount: {
				used: monthly.committedUsd,
				limit: monthly.monthlyLimitUsd,
				remaining: monthly.remainingUsd,
				unit: "usd",
			},
			status: statusFor(monthly.committedUsd, monthly.monthlyLimitUsd),
		});
	} else if (monthly && monthly.committedUsd > 0) {
		out.push({
			id: "lyber:usd:month",
			label: "Monthly spend",
			scope: { provider: PROVIDER },
			amount: { used: monthly.committedUsd, unit: "usd" },
			notes: ["No monthly limit set"],
		});
	}
	if (limits?.key?.monthlyLimitUsd) {
		notes.push(
			`This key: $${limits.key.committedUsd.toFixed(2)} of $${limits.key.monthlyLimitUsd.toFixed(2)} monthly limit`,
		);
	}

	return { provider: PROVIDER, fetchedAt: now, limits: out, notes, raw: { credits, limits } };
}

// ---------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------

async function getJson(path, apiKey, signal) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
	const onAbort = () => controller.abort();
	signal?.addEventListener("abort", onAbort, { once: true });
	try {
		const response = await fetch(`${BASE_URL}${path}`, {
			headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
			signal: controller.signal,
		});
		if (!response.ok) return { ok: false, status: response.status };
		return { ok: true, data: await response.json() };
	} catch {
		return { ok: false };
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort", onAbort);
	}
}

/** Single fetch path shared by the usage provider, the bar, /lyber-usage and /lyber-keys. */
async function loadUsage(apiKey, signal) {
	const [creditsResult, limitsResult] = await Promise.all([
		getJson("/credits", apiKey, signal),
		getJson("/credits/limits", apiKey, signal),
	]);
	if (!creditsResult.ok) return { error: `credits endpoint returned ${creditsResult.status ?? "no response"}` };
	const credits = parseCredits(creditsResult.data);
	if (!credits) return { error: "credits response changed shape" };
	const limits = limitsResult.ok ? parseLimits(limitsResult.data) : undefined;
	return { credits, limits, report: toUsageReport(credits, limits, Date.now()) };
}

// ---------------------------------------------------------------------------
// Model catalog refresh (GET /v1/models?client=coding)
// ---------------------------------------------------------------------------

function microToUsd(value) {
	return typeof value === "number" && Number.isFinite(value) ? value / 1_000_000 : 0;
}

function catalogToModel(entry) {
	const id = typeof entry?.id === "string" ? entry.id : undefined;
	if (!id) return undefined;
	const lyber = entry.lyber && typeof entry.lyber === "object" ? entry.lyber : {};
	if (lyber.ready === false) return undefined;
	const billing = entry.billing && typeof entry.billing === "object" ? entry.billing : {};
	const contextWindow = finite(entry.context_length) ?? 1_048_576;
	const maxTokens = Math.min(
		finite(lyber.max_output_tokens) ?? finite(lyber.default_output_tokens) ?? MAX_OUTPUT_TOKENS,
		MAX_OUTPUT_TOKENS,
	);
	return modelEntry(
		id,
		typeof entry.name === "string" && entry.name ? entry.name : id,
		{
			input: microToUsd(billing.input_micro_usdc_per_million_tokens),
			output: microToUsd(billing.output_micro_usdc_per_million_tokens),
			cacheRead: microToUsd(billing.cached_input_micro_usdc_per_million_tokens),
			cacheWrite: 0,
		},
		contextWindow,
		maxTokens,
		lyber.reasoning_effort_options,
		lyber.image_input === true,
	);
}

/**
 * omp calls fetchDynamicModels(apiKey) with the resolved key string (or
 * undefined) and iterates the result unconditionally — returning null would
 * TypeError inside the registry wrapper. A thrown error takes omp's failed-
 * fetch path (5-minute retry, static `models` kept); returning [] could be
 * cached as a successful empty roster for two hours. Hard-bounded by omp at
 * 15s; we cap at 10s.
 */
async function fetchCatalogModels(apiKey) {
	if (!apiKey || apiKey === "LYBER_API_KEY" || apiKey.startsWith("$")) {
		throw new Error("lyber: no credential for model discovery");
	}
	const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
	let lastError;
	for (const path of ["/models?client=coding", "/models"]) {
		try {
			const response = await fetch(`${BASE_URL}${path}`, {
				headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
				signal,
			});
			if (!response.ok) {
				lastError = new Error(`lyber catalog ${path}: HTTP ${response.status}`);
				continue;
			}
			const data = await response.json();
			const rows = Array.isArray(data?.data) ? data.data : [];
			const models = rows.map(catalogToModel).filter(Boolean);
			if (models.length > 0) return models;
			lastError = new Error(`lyber catalog ${path}: no ready models`);
		} catch (error) {
			lastError = error;
		}
	}
	throw lastError instanceof Error ? lastError : new Error("lyber catalog unavailable");
}

// ---------------------------------------------------------------------------
// Key pool (omp credential store)
// ---------------------------------------------------------------------------

function mask(key) {
	return key.length <= 14 ? key : `${key.slice(0, 12)}…${key.slice(-4)}`;
}

function formatReset(ms) {
	return new Date(ms).toLocaleString("en-US", {
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		hour12: false,
	});
}

/** omp's auth storage, when this build exposes one to extensions. */
function authStore(ctx) {
	const storage = ctx?.modelRegistry?.authStorage;
	if (!storage) return undefined;
	if (typeof storage.listStoredCredentials === "function") return storage;
	if (typeof storage.credentials?.list === "function" && typeof storage.getApiKey === "function") return storage;
	return undefined;
}

function isPiStorage(storage) {
	return typeof storage.listStoredCredentials === "function";
}

/** The usable key string inside a stored credential row, either shape. */
function credentialKeyOf(credential) {
	if (credential?.type === "api_key" && typeof credential.key === "string") return credential.key;
	if (credential?.type === "oauth" && typeof credential.access === "string") return credential.access;
	return undefined;
}

function storedKeys(ctx) {
	const storage = authStore(ctx);
	if (!storage) return [];
	const rows = isPiStorage(storage) ? storage.listStoredCredentials(PROVIDER) : storage.credentials.list(PROVIDER);
	return rows
		.map((row) => ({ id: row.id, key: credentialKeyOf(row?.credential) }))
		.filter((row) => typeof row.key === "string");
}

function sessionIdOf(ctx) {
	try {
		return ctx?.sessionManager?.getSessionId?.();
	} catch {
		return undefined;
	}
}

async function activeKey(ctx) {
	const storage = authStore(ctx);
	if (!storage) return undefined;
	try {
		return await storage.getApiKey(PROVIDER, sessionIdOf(ctx), {});
	} catch {
		return undefined;
	}
}

/** Park one key until `resetAt` so omp selects a sibling for later requests. */
async function parkKey(ctx, key, resetAt, reason, log) {
	const storage = authStore(ctx);
	if (!storage) return false;
	const params = {
		apiKey: key,
		retryAfterMs: Math.max(60_000, resetAt - Date.now()),
		providerTimed: true,
	};
	try {
		let result;
		if (typeof storage.markUsageLimitReached === "function") {
			result = await storage.markUsageLimitReached(PROVIDER, sessionIdOf(ctx), params);
		} else if (typeof storage.limits?.markReached === "function") {
			result = await storage.limits.markReached(PROVIDER, sessionIdOf(ctx), params);
		} else {
			return false;
		}
		log?.(`parked ${mask(key)} (${reason}) until ${formatReset(resetAt)}: ${JSON.stringify(result)}`);
		return true;
	} catch (error) {
		log?.(`park ${mask(key)} failed: ${String(error)}`);
		return false;
	}
}

/**
 * Walks the stored keys in omp's selection order, parking every key whose
 * balance is empty. Returns the key omp would use next, or `undefined` when
 * nothing is left.
 */
async function ensureUsableKey(ctx, log) {
	const storage = authStore(ctx);
	if (!storage) return { active: undefined, parked: [], total: 0 };

	const seen = new Set();
	const parked = [];
	for (let attempt = 0; attempt <= storedKeys(ctx).length; attempt++) {
		const active = await activeKey(ctx);
		if (!active || seen.has(active)) break;
		seen.add(active);

		const usage = await loadUsage(active);
		const exhaustion = usage.credits ? exhaustionFrom(usage.credits) : undefined;
		if (!exhaustion) {
			return { active, usage, parked, total: storedKeys(ctx).length };
		}
		await parkKey(ctx, active, exhaustion.resetAt, exhaustion.reason, log);
		parked.push({ key: active, ...exhaustion });
	}

	return { active: await activeKey(ctx), parked, total: storedKeys(ctx).length };
}

/**
 * Fetches usage for EVERY stored key in parallel and parks the empty ones.
 * Returns one entry per key (in store order) so the widget can show them all.
 */
async function loadAllUsage(ctx, log) {
	const keys = storedKeys(ctx);
	if (keys.length === 0) return { entries: [], active: undefined, total: 0 };

	const active = await activeKey(ctx);
	const entries = await Promise.all(
		keys.map(async (entry) => {
			const usage = await loadUsage(entry.key);
			if (!usage.credits) return { ...entry, isActive: entry.key === active, usage: undefined, error: usage.error };
			const exhaustion = exhaustionFrom(usage.credits);
			if (exhaustion) await parkKey(ctx, entry.key, exhaustion.resetAt, exhaustion.reason, log);
			return { ...entry, isActive: entry.key === active, usage, exhaustion, error: undefined };
		}),
	);
	return { entries, active, total: keys.length };
}

// ---------------------------------------------------------------------------
// Balance bar + /lyber-usage report
// ---------------------------------------------------------------------------

const BAR_WIDTH = 10;

export function formatBarSegment(label, used, limit, exhausted, paint) {
	if (!(limit > 0)) return undefined;
	const ratio = Math.min(1, Math.max(0, used / limit));
	const filled = Math.round(ratio * BAR_WIDTH);
	const bar = "▓".repeat(filled) + "░".repeat(BAR_WIDTH - filled);
	const body = `${bar} ${String(Math.round(ratio * 100)).padStart(2)}%`;
	const kind = exhausted || ratio >= 0.9 ? "error" : ratio >= 0.7 ? "warning" : "success";
	return `${label} ${paint ? paint(kind, body) : body}`;
}

/** One-line balance summary for the widget row. */
export function formatBalance(credits) {
	if (!credits) return "(balance unavailable)";
	const base = `$${credits.availableUsd.toFixed(2)}`;
	return credits.availableUsd <= 0 ? `${base} empty` : base;
}

export function formatQuotaBar(report, paint) {
	const segments = [];
	for (const limit of report.limits) {
		if (limit.id === "lyber:balance") continue;
		const segment = formatBarSegment(
			"Mo",
			limit.amount.used ?? 0,
			limit.amount.limit ?? 0,
			limit.status === "exhausted",
			paint,
		);
		if (segment) segments.push(segment);
	}
	return segments.join("   ");
}

export function formatReport(report) {
	const lines = ["Lyber"];
	for (const limit of report.limits) {
		const { used, limit: cap, remaining } = limit.amount;
		if (cap === undefined) {
			lines.push(`${limit.label.padEnd(16)}  $${(remaining ?? 0).toFixed(2)} left`);
			continue;
		}
		const reset = limit.window?.resetsAt
			? `    reset ${new Date(limit.window.resetsAt).toLocaleString("en-US", {
					month: "short",
					day: "numeric",
					hour: "2-digit",
					minute: "2-digit",
					hour12: false,
				})}`
			: "";
		lines.push(`${limit.label.padEnd(16)}  $${(used ?? 0).toFixed(2)} / $${cap.toFixed(2)}${reset}`);
	}
	for (const note of report.notes ?? []) lines.push(note);
	return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Extension
// ---------------------------------------------------------------------------

const QUOTA_ERROR_RE = /quota|credit|insufficient|exceed|balance|empty|limit/i;

function stringifyUnknown(value) {
	if (value instanceof Error) return value.message || value.stack || "Error";
	if (typeof value === "string") return value;
	try {
		return JSON.stringify(value) ?? String(value);
	} catch {
		return "Unknown error (non-serializable)";
	}
}

export default function (pi) {
	let timer;
	let widgetCtx;
	let visible = false;
	let generation = 0;
	let lastCheck = { key: undefined, at: 0 };
	// Provider of the last request, recorded in before_provider_request. The
	// auto_retry_start event fires after credential/model switches, so
	// ctx.model there can already point at the fallback, not the failure.
	let lastRequestProvider;

	const paint = (kind, text) => (widgetCtx?.ui?.theme?.fg ? widgetCtx.ui.theme.fg(kind, text) : text);
	const debug = (message) => pi.logger?.debug?.(`lyber keys: ${message}`);

	/** Index of `key` in the stored pool (1-based), for the `#n/m` label. */
	function keyIndex(ctx, key) {
		if (!key) return undefined;
		const keys = storedKeys(ctx);
		if (keys.length < 2) return undefined;
		const index = keys.findIndex((entry) => entry.key === key);
		return index === -1 ? undefined : { index: index + 1, total: keys.length };
	}

	/**
	 * Parks keys whose balance is empty so the next request picks one that has
	 * credit. Cheap when the pool has a single key or was just checked.
	 */
	async function enforceQuota(ctx, { force = false } = {}) {
		if (storedKeys(ctx).length === 0) return undefined;
		const active = await activeKey(ctx);
		if (!active) return undefined;
		if (!force && active === lastCheck.key && Date.now() - lastCheck.at < REFRESH_MS) return undefined;
		lastCheck = { key: active, at: Date.now() };
		return ensureUsableKey(ctx, debug);
	}

	async function refresh(ctx) {
		if (ctx) widgetCtx = ctx;
		if (!widgetCtx?.hasUI) return;
		const mine = ++generation;

		const { entries, total } = await loadAllUsage(widgetCtx, debug);
		if (mine !== generation) return;

		if (entries.length === 0) {
			if (visible) {
				widgetCtx.ui.setWidget(WIDGET_ID, undefined);
				visible = false;
			}
			return;
		}

		const rows = [];
		for (const entry of entries) {
			const idx = entries.findIndex((e) => e.key === entry.key);
			const marker = entry.isActive ? "→" : " ";
			if (!entry.usage?.report) {
				rows.push(`${marker} #${idx + 1}/${total} ${mask(entry.key)}  (balance unavailable${entry.error ? `: ${entry.error}` : ""})`);
				continue;
			}
			const balance = formatBalance(entry.usage.credits);
			const bar = formatQuotaBar(entry.usage.report, paint);
			const painted = entry.usage.credits.availableUsd <= 0 ? paint("error", balance) : balance;
			rows.push(`${marker} #${idx + 1}/${total} ${mask(entry.key)}  ${painted}${bar ? `  ${bar}` : ""}`);
		}
		if (rows.length === 0) {
			if (visible) {
				widgetCtx.ui.setWidget(WIDGET_ID, undefined);
				visible = false;
			}
			return;
		}
		widgetCtx.ui.setWidget(WIDGET_ID, rows, { placement: "belowEditor" });
		visible = true;
	}

	async function noteKeyFailure(key, error) {
		const rotate = QUOTA_ERROR_RE.test(stringifyUnknown(error));
		if (!rotate) return false;
		let resetAt = Date.now() + 60_000;
		let reason = "rate limited";
		try {
			const usage = await loadUsage(key);
			const exhaustion = usage.credits ? exhaustionFrom(usage.credits) : undefined;
			if (exhaustion) {
				resetAt = exhaustion.resetAt;
				reason = exhaustion.reason;
			}
		} catch {}
		if (widgetCtx) await parkKey(widgetCtx, key, resetAt, reason, debug);
		return true;
	}

	pi.registerProvider(PROVIDER, {
		name: "Lyber",
		baseUrl: BASE_URL,
		api: "openai-completions",
		// `oauth` makes apiKey a FALLBACK: a stored credential (/login lyber,
		// /lyber-keys) wins, LYBER_API_KEY is used only when none exists.
		// Without it a configured apiKey overrides the whole credential pool —
		// stored keys are never sent, and an unset env-var name goes out as the
		// literal bearer. The "oauth" here is a paste-key login, not a browser
		// flow: Lyber only issues bearer keys.
		apiKey: process.env.LYBER_API_KEY || "LYBER_API_KEY",
		oauth: {
			name: "Lyber",
			login: async (callbacks) =>
				(await callbacks.onPrompt({ message: "Lyber API key (lyber_prepaid_...)", secret: true }))?.trim(),
			getApiKey: (credential) => credential?.access ?? credential?.accessToken,
		},
		// No authHeader: it would pin a static `Authorization: Bearer <apiKey>`
		// on every request, overriding the resolved credential (stored keys,
		// failover). openai-completions already sends Bearer from the credential.
		models: FALLBACK_MODELS,
		fetchDynamicModels: fetchCatalogModels,
		usage: {
			id: PROVIDER,
			validatesCredentials: true,
			async fetchUsage(params, ctx) {
				const apiKey =
					params.credential?.apiKey ??
					params.credential?.accessToken ??
					params.credential?.access ??
					params.credential?.key;
				// The unresolved apiKey fallback can surface as the literal env
				// var name — never send it to the credits endpoint.
				if (!apiKey || apiKey === "LYBER_API_KEY" || apiKey.startsWith("$")) return null;
				const { report, error } = await loadUsage(apiKey, params.signal);
				if (!report) ctx?.logger?.warn?.(`lyber usage: ${error}`);
				return report ?? null;
			},
		},
	});

	pi.registerCommand("lyber-usage", {
		description: "Show Lyber prepaid balance and monthly spend limits",
		async handler(_args, ctx) {
			widgetCtx = ctx ?? widgetCtx;
			const { active, parked, total } = await ensureUsableKey(ctx, debug);
			const apiKey = active ?? (await activeKey(ctx)) ?? process.env.LYBER_API_KEY;
			if (!apiKey) {
				ctx.ui.notify(
					"No Lyber credential. Run /login lyber, /lyber-keys add lyber_prepaid_..., or set LYBER_API_KEY.",
					"error",
				);
				return;
			}
			const { report, error } = await loadUsage(apiKey);
			if (!report) {
				ctx.ui.notify(`Lyber credits request failed: ${error}.`, "error");
				return;
			}
			const position = keyIndex(ctx, apiKey);
			const lines = [formatReport(report)];
			if (position) lines.push(`Key               #${position.index}/${position.total}  ${mask(apiKey)}`);
			if (parked.length > 0) {
				lines.push(
					`Parked            ${parked.map((entry) => `${mask(entry.key)} (${entry.reason}, retry ${formatReset(entry.resetAt)})`).join(", ")}`,
				);
			}
			ctx.ui.notify(lines.join("\n"), "info");
		},
	});

	pi.registerCommand("lyber-keys", {
		description: "List, add, or remove Lyber API keys used for credit failover",
		async handler(args, ctx) {
			widgetCtx = ctx ?? widgetCtx;
			const storage = authStore(ctx);
			if (!storage) {
				ctx.ui.notify("This omp build does not expose credential storage to extensions.", "error");
				return;
			}
			const [subcommand, ...rest] = String(args ?? "").trim().split(/\s+/);
			const keys = storedKeys(ctx);
			const active = await activeKey(ctx);

			if (subcommand === "add") {
				const key = rest.join("").trim();
				if (!key) {
					ctx.ui.notify("Usage: /lyber-keys add lyber_prepaid_...", "error");
					return;
				}
				if (keys.some((entry) => entry.key === key)) {
					ctx.ui.notify(`Key ${mask(key)} is already stored.`, "info");
					return;
				}
				if (isPiStorage(storage)) {
					await storage.set(PROVIDER, [
						...storage.listStoredCredentials(PROVIDER).map((row) => row.credential),
						{ type: "api_key", key, source: "login" },
					]);
					await storage.reload?.();
				} else {
					await storage.credentials.upsert(PROVIDER, { type: "api_key", key, source: "login" });
				}
				ctx.ui.notify(`Added Lyber key ${mask(key)}.`, "info");
				return;
			}

			if (subcommand === "remove") {
				const target = rest[0] ?? "";
				const index = /^\d+$/.test(target) ? Number(target) : Number.NaN;
				const entry = keys[index - 1];
				if (!entry) {
					ctx.ui.notify(`Usage: /lyber-keys remove <1-${keys.length}>`, "error");
					return;
				}
				if (isPiStorage(storage)) {
					await storage.removeCredential(PROVIDER, entry.id);
					await storage.reload?.();
				} else {
					await storage.credentials.removeById(PROVIDER, entry.id);
				}
				ctx.ui.notify(`Removed Lyber key ${mask(entry.key)}.`, "info");
				return;
			}

			const lines = [`Lyber keys  ${keys.length}${keys.length ? `  (active: #${keys.findIndex((entry) => entry.key === active) + 1 || "-"})` : ""}`];
			keys.forEach((entry, index) => {
				const state = entry.key === active ? "in use" : "ready";
				lines.push(`${entry.key === active ? "→" : " "} ${index + 1}  ${mask(entry.key).padEnd(24)} ${state}`);
			});
			const envKey = process.env.LYBER_API_KEY;
			if (keys.length === 0 && envKey) {
				lines.push("Only the environment key is configured; /lyber-keys needs stored keys.");
			}
			lines.push("Add: /lyber-keys add lyber_prepaid_...   Remove: /lyber-keys remove <n>");
			ctx.ui.notify(lines.join("\n"), "info");
		},
	});

	// Park empty keys before omp resolves the credential for a turn or request.
	pi.on("before_agent_start", async (_event, ctx) => {
		widgetCtx = ctx ?? widgetCtx;
		await enforceQuota(ctx);
	});

	pi.on("before_provider_request", async (_event, ctx) => {
		widgetCtx = ctx ?? widgetCtx;
		lastRequestProvider = ctx?.model?.provider;
		if (lastRequestProvider !== PROVIDER) return;
		await enforceQuota(ctx);
	});

	// Copy credentials stored under the pre-rename provider id so upgrades keep
	// their keys without a re-login. Runs once per session; no-op when the new
	// provider already has keys or the legacy pool is empty.
	async function migrateLegacyCredentials(ctx) {
		const storage = authStore(ctx);
		if (!storage || storedKeys(ctx).length > 0) return;
		const legacyRows = isPiStorage(storage)
			? storage.listStoredCredentials(LEGACY_PROVIDER)
			: storage.credentials.list(LEGACY_PROVIDER);
		const credentials = legacyRows.map((row) => row?.credential).filter(Boolean);
		if (credentials.length === 0) return;
		// Copy first; only after every upsert succeeds, delete the legacy rows.
		// Copy-without-delete would resurrect keys the user later removes with
		// /lyber-keys remove once the new pool runs empty.
		try {
			if (isPiStorage(storage)) {
				await storage.set(PROVIDER, credentials);
				await storage.reload?.();
			} else {
				for (const credential of credentials) await storage.credentials.upsert(PROVIDER, credential);
			}
		} catch (error) {
			debug(`credential migration failed: ${String(error)}`);
			return;
		}
		try {
			if (isPiStorage(storage)) {
				for (const row of legacyRows) await storage.removeCredential?.(LEGACY_PROVIDER, row.id);
			} else {
				for (const row of legacyRows) await storage.credentials.removeById?.(LEGACY_PROVIDER, row.id);
			}
			await storage.reload?.();
			debug(`migrated ${credentials.length} credential(s) from provider "${LEGACY_PROVIDER}"`);
		} catch (error) {
			debug(`legacy credential cleanup failed: ${String(error)}`);
		}
	}

	pi.on("session_start", async (_event, ctx) => {
		clearInterval(timer);
		await migrateLegacyCredentials(ctx);
		await enforceQuota(ctx, { force: true });
		const tick = () => void refresh();
		timer = typeof ctx?.setInterval === "function" ? ctx.setInterval(tick, REFRESH_MS) : setInterval(tick, REFRESH_MS);
		timer?.unref?.();
		await refresh(ctx);
	});

	pi.on("agent_end", async (_event, ctx) => {
		await refresh(ctx);
	});

	// A credit rejection that still reached the gateway: park that key so the
	// next request (and any retry that re-resolves credentials) uses a sibling.
	// lastRequestProvider is the provider of the request that failed —
	// ctx.model at retry time can already be the post-switch fallback. And
	// park ONLY on proven exhaustion: after omp rotates credentials,
	// activeKey() is the healthy sibling, and parking it for a fixed minute
	// would bench a good key for nothing.
	pi.on("auto_retry_start", async (event, ctx) => {
		widgetCtx = ctx ?? widgetCtx;
		if (lastRequestProvider !== PROVIDER) return;
		const message = String(event?.errorMessage ?? "");
		if (!QUOTA_ERROR_RE.test(message)) return;
		const key = await activeKey(ctx);
		if (!key) return;
		const usage = await loadUsage(key);
		const exhaustion = usage.credits ? exhaustionFrom(usage.credits) : undefined;
		if (!exhaustion) return;
		await parkKey(ctx, key, exhaustion.resetAt, exhaustion.reason, debug);
	});

	pi.on("session_shutdown", () => {
		const clear = widgetCtx?.clearTimer;
		if (timer) {
			if (typeof clear === "function") clear.call(widgetCtx, timer);
			else clearInterval(timer);
		}
		timer = undefined;
		widgetCtx = undefined;
		visible = false;
		lastCheck = { key: undefined, at: 0 };
		generation += 1;
	});
}
