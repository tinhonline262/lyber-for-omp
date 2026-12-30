import assert from "node:assert/strict";
import test from "node:test";

import {
	exhaustionFrom,
	formatBalance,
	formatReport,
	parseCredits,
	parseLimits,
	toUsageReport,
} from "../omp/lyber.ts";

const NOW = Date.UTC(2026, 11, 30, 12, 0);

function credits(overrides = {}) {
	return parseCredits({
		currency: "USDC",
		decimals: 6,
		available_micro_usdc: 9_640_000,
		spent_micro_usdc: 310_000,
		reserved_micro_usdc: 50_000,
		deposited_micro_usdc: 10_000_000,
		stripe_credit_micro: 0,
		promotional_credit_micro: 0,
		...overrides,
	});
}

test("parseCredits converts micro-USDC to USD", () => {
	const c = credits();
	assert.equal(c.availableUsd, 9.64);
	assert.equal(c.spentUsd, 0.31);
	assert.equal(c.reservedUsd, 0.05);
	assert.equal(c.depositedUsd, 10);
});

test("parseCredits rejects payloads without a balance", () => {
	assert.equal(parseCredits(undefined), undefined);
	assert.equal(parseCredits({}), undefined);
	assert.equal(parseCredits({ available_micro_usdc: "lots" }), undefined);
});

test("parseLimits reads account and key monthly limits", () => {
	const limits = parseLimits({
		currency: "USDC",
		decimals: 6,
		month_start: "2026-12-01T00:00:00+00:00",
		account: { monthly_limit_micro: 50_000_000, committed_micro: 360_000, remaining_micro: 49_640_000 },
		key: { key_id: "k1", monthly_limit_micro: null, committed_micro: 120_000, remaining_micro: null },
	});
	assert.equal(limits.account.monthlyLimitUsd, 50);
	assert.equal(limits.account.committedUsd, 0.36);
	assert.equal(limits.account.remainingUsd, 49.64);
	assert.equal(limits.key.keyId, "k1");
});

test("exhaustionFrom parks only empty balances", () => {
	assert.equal(exhaustionFrom(credits(), NOW), undefined);
	const empty = credits({ available_micro_usdc: 0 });
	const result = exhaustionFrom(empty, NOW);
	assert.equal(result.reason, "credits");
	assert.equal(result.resetAt, NOW + 15 * 60_000);
});

test("toUsageReport emits balance plus monthly window", () => {
	const c = credits();
	const limits = parseLimits({
		month_start: "2026-12-01T00:00:00+00:00",
		account: { monthly_limit_micro: 50_000_000, committed_micro: 360_000, remaining_micro: 49_640_000 },
	});
	const report = toUsageReport(c, limits, NOW);
	assert.equal(report.provider, "lyberai");
	const balance = report.limits.find((l) => l.id === "lyber:balance");
	assert.equal(balance.amount.remaining, 9.64);
	const month = report.limits.find((l) => l.id === "lyber:usd:month");
	assert.equal(month.amount.used, 0.36);
	assert.equal(month.amount.limit, 50);
	assert.equal(month.status, "ok");
});

test("formatReport renders balance and monthly lines", () => {
	const report = toUsageReport(credits(), undefined, NOW);
	const text = formatReport(report);
	assert.match(text, /Lyber/);
	assert.match(text, /Prepaid balance\s+\$9\.64 left/);
});

test("formatBalance marks empty credit", () => {
	assert.equal(formatBalance(credits()), "$9.64");
	assert.equal(formatBalance(credits({ available_micro_usdc: 0 })), "$0.00 empty");
	assert.equal(formatBalance(undefined), "(balance unavailable)");
});
