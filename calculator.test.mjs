import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);
const calc = require("./calculator.js");

test("representative presets match PLAYBOOK USD list prices", () => {
  const expected = {
    full: 149.99,
    midTwoVendor: 119.99,
    midUltraOnly: 99.99,
    optimizedWithX: 69.99,
    minimalTwoVendor: 39.99,
  };

  for (const [presetKey, monthlyUsd] of Object.entries(expected)) {
    const preset = calc.PRESETS[presetKey];
    assert.ok(preset, `preset ${presetKey} should exist`);
    const res = calc.simulate(preset);
    assert.equal(res.costs.grossMonthlyUsd, monthlyUsd);
    assert.equal(res.costs.grossAnnualUsd, Math.round(monthlyUsd * 12 * 100) / 100);
  }
});

test("benefit deductions respect plan eligibility and never exceed Google plan price", () => {
  // Ultra 5x: both YouTube Family and storage apply
  const ultraRes = calc.simulate({
    googlePlan: "ultra5x",
    claudePlan: "pro",
    chatgptPlan: "none",
    xPremium: false,
    deductYoutubeFamily: true,
    youtubeFamilyUsd: 22.99,
    deductCloudStorage: true,
    cloudStorageUsd: 9.99,
  });
  assert.equal(ultraRes.costs.grossMonthlyUsd, 119.99);
  assert.equal(ultraRes.costs.benefitDeductionUsd, 32.98);
  assert.equal(ultraRes.costs.netAiMonthlyUsd, 87.01);

  // Pro: storage applies, YouTube Family does NOT apply
  const proRes = calc.simulate({
    googlePlan: "pro",
    claudePlan: "pro",
    chatgptPlan: "none",
    xPremium: false,
    deductYoutubeFamily: true,
    youtubeFamilyUsd: 22.99,
    deductCloudStorage: true,
    cloudStorageUsd: 9.99,
  });
  assert.equal(proRes.costs.appliedYoutubeCreditUsd, 0);
  assert.equal(proRes.costs.appliedStorageCreditUsd, 9.99);
  assert.equal(proRes.costs.benefitDeductionUsd, 9.99);
  assert.equal(proRes.costs.netAiMonthlyUsd, 30);

  // Pro with excessive storage credit input: clamped at Google Pro price ($19.99)
  const clampedRes = calc.simulate({
    googlePlan: "pro",
    claudePlan: "none",
    chatgptPlan: "none",
    xPremium: false,
    deductCloudStorage: true,
    cloudStorageUsd: 50,
  });
  assert.equal(clampedRes.costs.benefitDeductionUsd, 19.99);
  assert.equal(clampedRes.costs.netAiMonthlyUsd, 0);

  // Plus: neither benefit applies
  const plusRes = calc.simulate({
    googlePlan: "plus",
    claudePlan: "none",
    chatgptPlan: "none",
    xPremium: false,
    deductYoutubeFamily: true,
    deductCloudStorage: true,
  });
  assert.equal(plusRes.costs.benefitDeductionUsd, 0);
  assert.equal(plusRes.costs.netAiMonthlyUsd, 4.99);
});

test("usage split normalizes arbitrary numbers safely", () => {
  const norm = calc.normalizeUsageSplit(20, 40, 20);
  assert.equal(norm.designPct, 25);
  assert.equal(norm.dailyPct, 50);
  assert.equal(norm.reviewPct, 25);

  // Values above 100 are clamped to 100 before normalizing
  const clamped = calc.normalizeUsageSplit(30, 140, 30);
  assert.equal(
    Math.round((clamped.designPct + clamped.dailyPct + clamped.reviewPct) * 10) / 10,
    100
  );

  const zeroNorm = calc.normalizeUsageSplit(0, 0, 0);
  assert.equal(zeroNorm.designPct + zeroNorm.dailyPct + zeroNorm.reviewPct, 100);
});

test("invalid numeric inputs and alternative breakeven target modes are handled safely", () => {
  const res = calc.simulate({
    googlePlan: "ultra5x",
    claudePlan: "pro",
    xPremium: false,
    customUsd: -50,
    deductYoutubeFamily: true,
    youtubeFamilyUsd: 22.99,
    weeklyHours: "invalid",
    breakevenTargetMode: "currentNet",
  });
  assert.equal(res.costs.plans.customUsd, 0);
  assert.equal(res.costs.weeklyHours, 14);
  assert.equal(res.breakeven.targetMonthlyUsd, res.costs.netAiMonthlyUsd);

  const resRec = calc.simulate({
    googlePlan: "ultra5x",
    claudePlan: "pro",
    xPremium: false,
    weeklyHours: 5,
    rateLimitHits: 0,
    breakevenTargetMode: "recommended",
  });
  assert.equal(resRec.breakeven.targetMonthlyUsd, resRec.diagnosis.recommendedMonthlyUsd);
  assert.equal(resRec.breakeven.targetMonthlyUsd, 39.99);
});

test("diagnosis branches cover key optimization scenarios", () => {
  // No plan
  const noPlan = calc.simulate({
    googlePlan: "none",
    claudePlan: "none",
    chatgptPlan: "none",
    xPremium: false,
    customUsd: 0,
  });
  assert.equal(noPlan.diagnosis.code, "no-plan");

  // API pay-as-you-go candidate
  const apiPayg = calc.simulate({
    googlePlan: "pro",
    claudePlan: "pro",
    chatgptPlan: "none",
    xPremium: false,
    weeklyHours: 2,
    rateLimitHits: 0,
  });
  assert.equal(apiPayg.diagnosis.code, "api-payg");
  assert.ok(apiPayg.diagnosis.monthlySavingsUsd > 0);

  // Downgrade from Ultra 5x to Pro x2
  const downgrade = calc.simulate({
    googlePlan: "ultra5x",
    claudePlan: "pro",
    chatgptPlan: "none",
    xPremium: true,
    weeklyHours: 6,
    rateLimitHits: 0,
  });
  assert.equal(downgrade.diagnosis.code, "downgrade-to-pro");
  assert.equal(downgrade.diagnosis.recommendedMonthlyUsd, 69.99);
  assert.equal(downgrade.diagnosis.monthlySavingsUsd, 80);

  // Heavy plan with frequent rate-limit hits -> routing warning
  const rebalance = calc.simulate({
    googlePlan: "ultra5x",
    claudePlan: "pro",
    chatgptPlan: "none",
    xPremium: false,
    weeklyHours: 18,
    rateLimitHits: 5,
  });
  assert.equal(rebalance.diagnosis.code, "rebalance-routing");
  assert.equal(rebalance.diagnosis.severity, "alert");

  // Pro plan hitting limits -> consider Ultra 5x split
  const upgrade = calc.simulate({
    googlePlan: "pro",
    claudePlan: "pro",
    chatgptPlan: "none",
    xPremium: false,
    weeklyHours: 16,
    rateLimitHits: 4,
  });
  assert.equal(upgrade.diagnosis.code, "upgrade-ultra-split");

  // Ultra single
  const ultraSingle = calc.simulate({
    googlePlan: "ultra5x",
    claudePlan: "none",
    chatgptPlan: "none",
    xPremium: false,
    weeklyHours: 14,
    rateLimitHits: 1,
  });
  assert.equal(ultraSingle.diagnosis.code, "ultra-single");

  // Duplicate heavy plans across multiple vendors (high usage -> consolidate to 1 heavy + 1 Pro)
  const dupHeavy = calc.simulate({
    googlePlan: "ultra5x",
    claudePlan: "max",
    chatgptPlan: "none",
    xPremium: false,
    weeklyHours: 16,
    rateLimitHits: 1,
  });
  assert.equal(dupHeavy.diagnosis.badge, "上位枠重複注意");
  assert.equal(dupHeavy.diagnosis.recommendedMonthlyUsd, 119.99);

  // Duplicate heavy plans with LOW usage -> keep downgrade-to-pro ($39.99), do NOT overwrite to $119.99
  const dupHeavyLowUsage = calc.simulate({
    googlePlan: "ultra5x",
    claudePlan: "max",
    chatgptPlan: "none",
    xPremium: false,
    weeklyHours: 5,
    rateLimitHits: 0,
  });
  assert.equal(dupHeavyLowUsage.diagnosis.code, "downgrade-to-pro");
  assert.equal(dupHeavyLowUsage.diagnosis.recommendedMonthlyUsd, 39.99);
  assert.equal(dupHeavyLowUsage.diagnosis.monthlySavingsUsd, 160);
  assert.ok(
    !dupHeavyLowUsage.diagnosis.actions.some((a) => a.includes("上位枠へ集約")),
    "low-usage downgrade should not include contradictory consolidate-to-heavy action"
  );
  assert.ok(
    dupHeavyLowUsage.diagnosis.reasons.some((r) => r.includes("2社の上位プラン")),
    "low-usage downgrade should still mention duplicate heavy plans in reasons"
  );

  // Duplicate heavy plans with ULTRA-LOW usage -> keep api-payg ($20), do NOT overwrite
  const dupHeavyVeryLow = calc.simulate({
    googlePlan: "ultra5x",
    claudePlan: "max",
    chatgptPlan: "none",
    xPremium: false,
    weeklyHours: 2,
    rateLimitHits: 0,
  });
  assert.equal(dupHeavyVeryLow.diagnosis.code, "api-payg");
  assert.equal(dupHeavyVeryLow.diagnosis.recommendedMonthlyUsd, 20);
  assert.equal(dupHeavyVeryLow.diagnosis.monthlySavingsUsd, 179.99);
});

test("diagnosis copy reflects actual subscribed heavy plan (Ultra 20x / Claude Max / ChatGPT Pro)", () => {
  // Ultra 20x single should say Ultra 20x, never Ultra 5x
  const ultra20Single = calc.simulate({
    googlePlan: "ultra20x",
    claudePlan: "none",
    chatgptPlan: "none",
    xPremium: false,
    weeklyHours: 16,
    rateLimitHits: 1,
  });
  assert.equal(ultra20Single.diagnosis.code, "ultra-single");
  assert.match(ultra20Single.diagnosis.title, /Ultra 20x/);
  assert.match(ultra20Single.diagnosis.recommendedPlanSummary, /Ultra 20x.*\$199\.99/);
  assert.doesNotMatch(ultra20Single.diagnosis.title, /Ultra 5x/);
  assert.doesNotMatch(ultra20Single.diagnosis.recommendedPlanSummary, /Ultra 5x/);

  // Claude Max single (balanced) should say Claude Max, never Ultra 5x
  const claudeMaxOnly = calc.simulate({
    googlePlan: "none",
    claudePlan: "max",
    chatgptPlan: "none",
    xPremium: false,
    weeklyHours: 15,
    rateLimitHits: 1,
  });
  assert.equal(claudeMaxOnly.diagnosis.code, "balanced");
  assert.match(claudeMaxOnly.diagnosis.title, /Claude Max/);
  assert.doesNotMatch(claudeMaxOnly.diagnosis.title, /Ultra 5x/);
  assert.doesNotMatch(claudeMaxOnly.diagnosis.recommendedPlanSummary, /Ultra 5x/);

  // Ultra 20x + Claude Pro (balanced multi-vendor) should say Ultra 20x, never Ultra 5x
  const ultra20PlusClaude = calc.simulate({
    googlePlan: "ultra20x",
    claudePlan: "pro",
    chatgptPlan: "none",
    xPremium: false,
    weeklyHours: 18,
    rateLimitHits: 1,
  });
  assert.equal(ultra20PlusClaude.diagnosis.code, "balanced");
  assert.match(ultra20PlusClaude.diagnosis.title, /Ultra 20x/);
  assert.doesNotMatch(ultra20PlusClaude.diagnosis.title, /Ultra 5x/);
});

test("rebalance-routing preserves subscribed plan instead of recommending Ultra 5x downgrade or upsell", () => {
  // Ultra 20x single with frequent rate limits -> keep $199.99, do NOT recommend dropping to $119.99
  const ultra20Limit = calc.simulate({
    googlePlan: "ultra20x",
    claudePlan: "none",
    chatgptPlan: "none",
    xPremium: false,
    weeklyHours: 16,
    rateLimitHits: 5,
  });
  assert.equal(ultra20Limit.diagnosis.code, "rebalance-routing");
  assert.equal(ultra20Limit.diagnosis.recommendedMonthlyUsd, 199.99);
  assert.equal(ultra20Limit.diagnosis.monthlySavingsUsd, 0);
  assert.match(ultra20Limit.diagnosis.title, /Ultra 20x/);
  assert.doesNotMatch(ultra20Limit.diagnosis.recommendedPlanSummary, /Ultra 5x/);

  // Claude Max single ($100) with frequent rate limits -> keep $100, do NOT upsell to $119.99
  const claudeMaxLimit = calc.simulate({
    googlePlan: "none",
    claudePlan: "max",
    chatgptPlan: "none",
    xPremium: false,
    weeklyHours: 16,
    rateLimitHits: 5,
  });
  assert.equal(claudeMaxLimit.diagnosis.code, "rebalance-routing");
  assert.equal(claudeMaxLimit.diagnosis.recommendedMonthlyUsd, 100);
  assert.equal(claudeMaxLimit.diagnosis.monthlySavingsUsd, 0);
  assert.match(claudeMaxLimit.diagnosis.title, /Claude Max/);
  assert.doesNotMatch(claudeMaxLimit.diagnosis.recommendedPlanSummary, /Ultra 5x/);

  // Ultra 20x + Claude Max with frequent rate limits -> keep current ($299.99) first, suggest consolidation conditionally after routing settles
  const ultra20AndMaxLimit = calc.simulate({
    googlePlan: "ultra20x",
    claudePlan: "max",
    chatgptPlan: "none",
    xPremium: false,
    weeklyHours: 18,
    rateLimitHits: 4,
  });
  assert.equal(ultra20AndMaxLimit.diagnosis.code, "rebalance-routing");
  assert.equal(ultra20AndMaxLimit.diagnosis.recommendedMonthlyUsd, 299.99);
  assert.equal(ultra20AndMaxLimit.diagnosis.monthlySavingsUsd, 0);
  assert.match(ultra20AndMaxLimit.diagnosis.recommendedPlanSummary, /維持してモデル分業を見直す/);
  assert.match(ultra20AndMaxLimit.diagnosis.recommendedPlanSummary, /落ち着いたら.*\$219\.99/);
  assert.ok(
    ultra20AndMaxLimit.diagnosis.actions.some((a) => a.includes("落ち着いた後") && a.includes("$219.99")),
    "rebalance-routing consolidation action should be conditional on rate limits settling"
  );
});

test("duplicate heavy plans without Google subscription use actual subscribed plan prices", () => {
  // Claude Max ($100) + ChatGPT Pro ($200) with normal rate limits -> consolidate to Claude Max ($100) + Pro ($20) = $120, NEVER $99.99
  const claudeAndGpt = calc.simulate({
    googlePlan: "none",
    claudePlan: "max",
    chatgptPlan: "pro",
    xPremium: false,
    weeklyHours: 16,
    rateLimitHits: 1,
  });
  assert.equal(claudeAndGpt.diagnosis.badge, "上位枠重複注意");
  assert.equal(claudeAndGpt.diagnosis.recommendedMonthlyUsd, 120);
  assert.equal(claudeAndGpt.diagnosis.monthlySavingsUsd, 180);
  assert.match(claudeAndGpt.diagnosis.recommendedPlanSummary, /Claude Max \(\$100\.00\)/);
  assert.doesNotMatch(claudeAndGpt.diagnosis.recommendedPlanSummary, /\$99\.99|Ultra 5x/);

  // Ultra 20x ($199.99) + ChatGPT Pro ($200) -> consolidate to Ultra 20x ($199.99) + Pro ($20) = $219.99
  const extremePair = calc.simulate({
    googlePlan: "ultra20x",
    claudePlan: "none",
    chatgptPlan: "pro",
    xPremium: false,
    weeklyHours: 18,
    rateLimitHits: 1,
  });
  assert.equal(extremePair.diagnosis.badge, "上位枠重複注意");
  assert.equal(extremePair.diagnosis.recommendedMonthlyUsd, 219.99);
  assert.equal(extremePair.diagnosis.monthlySavingsUsd, 180);
  assert.match(extremePair.diagnosis.recommendedPlanSummary, /Google AI Ultra 20x \(\$199\.99\)/);
  assert.doesNotMatch(extremePair.diagnosis.recommendedPlanSummary, /\$99\.99|Ultra 5x/);
});

test("customUsd and xPremium are preserved in recommendedMonthlyUsd so savings are never overstated", () => {
  // downgrade-to-pro with $100 customUsd: savings must be only AI plan reduction ($80), not $180
  const downCustom = calc.simulate({
    googlePlan: "ultra5x",
    claudePlan: "pro",
    chatgptPlan: "none",
    xPremium: false,
    customUsd: 100,
    weeklyHours: 6,
    rateLimitHits: 0,
  });
  assert.equal(downCustom.diagnosis.code, "downgrade-to-pro");
  assert.equal(downCustom.costs.grossMonthlyUsd, 219.99);
  assert.equal(downCustom.diagnosis.recommendedMonthlyUsd, 139.99);
  assert.equal(downCustom.diagnosis.monthlySavingsUsd, 80);
  assert.match(downCustom.diagnosis.recommendedPlanSummary, /\$100\.00据え置き/);

  // api-payg with xPremium ($30) and customUsd ($25): only AI core ($39.99 -> $20) is counted as savings
  const paygWithExtras = calc.simulate({
    googlePlan: "pro",
    claudePlan: "pro",
    chatgptPlan: "none",
    xPremium: true,
    customUsd: 25,
    weeklyHours: 2,
    rateLimitHits: 0,
  });
  assert.equal(paygWithExtras.diagnosis.code, "api-payg");
  assert.equal(paygWithExtras.costs.grossMonthlyUsd, 94.99);
  assert.equal(paygWithExtras.diagnosis.recommendedMonthlyUsd, 75);
  assert.equal(paygWithExtras.diagnosis.monthlySavingsUsd, 19.99);
  assert.match(paygWithExtras.diagnosis.recommendedPlanSummary, /X Premium.*据え置き/);

  // api-payg with only X Premium ($30) and no AI core: no bogus $0 Pro downgrade text
  const paygXOnly = calc.simulate({
    googlePlan: "none",
    claudePlan: "none",
    chatgptPlan: "none",
    xPremium: true,
    customUsd: 0,
    weeklyHours: 2,
    rateLimitHits: 0,
  });
  assert.equal(paygXOnly.diagnosis.code, "api-payg");
  assert.equal(paygXOnly.diagnosis.recommendedMonthlyUsd, 30);
  assert.equal(paygXOnly.diagnosis.monthlySavingsUsd, 0);
  assert.doesNotMatch(paygXOnly.diagnosis.recommendedPlanSummary, /Pro単体 \(\$0\.00/);
});

test("public simulator outputs avoid personal phrasing or internal model nicknames", () => {
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  const calcJs = fs.readFileSync(path.join(__dirname, "calculator.js"), "utf8");
  assert.doesNotMatch(html, /現行フル併用/);
  assert.doesNotMatch(calcJs, /現行フル併用|\bNeon\b|\bCarbon\b/);
});

test("breakeven uses net proceeds after platform fees to avoid underestimating required sales", () => {
  const res = calc.simulate({
    googlePlan: "ultra5x",
    claudePlan: "pro",
    chatgptPlan: "none",
    xPremium: true,
    breakevenTargetMode: "currentGross",
    hourlyValueUsd: 25,
    productPriceUsd: 9,
    platformFeePct: 15,
    aspUnitUsd: 10,
    mixProductCount: 10,
    mixAspCount: 8,
  });

  assert.equal(res.breakeven.targetMonthlyUsd, 149.99);
  assert.equal(res.breakeven.productNetUnitUsd, 7.65);
  // $149.99 / $7.65 = 19.606... -> ceil = 20 (naive gross $149.99 / $9 = 17)
  assert.equal(res.breakeven.productSalesNeeded, 20);
  assert.equal(res.breakeven.productNaiveSalesNeeded, 17);
  assert.ok(res.breakeven.productSalesNeeded > res.breakeven.productNaiveSalesNeeded);

  // ASP: $149.99 / $10 = 14.999 -> ceil = 15
  assert.equal(res.breakeven.aspConversionsNeeded, 15);

  // Time saved: $149.99 / $25 = 6.00 h/month
  assert.equal(res.breakeven.timeSavedHoursNeeded, 6);

  // Mix: 10 * $7.65 ($76.50) + 8 * $10 ($80.00) = $156.50 -> surplus +$6.51
  assert.equal(res.breakeven.mixTotalRevenueUsd, 156.5);
  assert.equal(res.breakeven.mixSurplusUsd, 6.51);
  assert.ok(res.breakeven.mixCoveragePct > 100);
});

test("breakeven ceils before rounding so fractional cents never undercount required units", () => {
  // $40.01 / $10 = 4.001 -> must ceil to 5 (4 * $10 = $40.00 < $40.01)
  const overByCent = calc.simulate({
    googlePlan: "none",
    claudePlan: "none",
    chatgptPlan: "none",
    xPremium: false,
    customUsd: 40.01,
    breakevenTargetMode: "currentGross",
    productPriceUsd: 10,
    platformFeePct: 0,
    aspUnitUsd: 10,
  });
  assert.equal(overByCent.breakeven.targetMonthlyUsd, 40.01);
  assert.equal(overByCent.breakeven.aspConversionsNeeded, 5);
  assert.equal(overByCent.breakeven.productSalesNeeded, 5);
  assert.equal(overByCent.breakeven.productNaiveSalesNeeded, 5);

  // Exact multiple boundaries: $40.00 / $10 = 4 and $22.95 / $7.65 = 3
  const exactTen = calc.simulate({
    googlePlan: "none",
    claudePlan: "none",
    chatgptPlan: "none",
    xPremium: false,
    customUsd: 40,
    breakevenTargetMode: "currentGross",
    productPriceUsd: 10,
    platformFeePct: 0,
    aspUnitUsd: 10,
  });
  assert.equal(exactTen.breakeven.aspConversionsNeeded, 4);
  assert.equal(exactTen.breakeven.productSalesNeeded, 4);

  const exactNet = calc.simulate({
    googlePlan: "none",
    claudePlan: "none",
    chatgptPlan: "none",
    xPremium: false,
    customUsd: 22.95,
    breakevenTargetMode: "currentGross",
    productPriceUsd: 9,
    platformFeePct: 15, // net unit = $7.65, 3 * $7.65 = $22.95 exactly
    aspUnitUsd: 10,
  });
  assert.equal(exactNet.breakeven.productNetUnitUsd, 7.65);
  assert.equal(exactNet.breakeven.productSalesNeeded, 3);
});

test("breakeven preset targets and optional exchange rate formatting work cleanly", () => {
  const res69 = calc.simulate({
    googlePlan: "ultra5x",
    claudePlan: "pro",
    xPremium: true,
    breakevenTargetMode: "preset69",
    exchangeRate: 150,
  });
  assert.equal(res69.breakeven.targetMonthlyUsd, 69.99);
  assert.match(res69.shareTexts.markdown, /JPY/);
  assert.doesNotMatch(res69.shareTexts.markdown, /undefined|NaN/);
  assert.doesNotMatch(res69.shareTexts.sns, /undefined|NaN/);

  const resUsdOnly = calc.simulate({
    googlePlan: "pro",
    claudePlan: "pro",
    xPremium: false,
    exchangeRate: "",
  });
  assert.equal(resUsdOnly.costs.exchangeRate, null);
  assert.doesNotMatch(resUsdOnly.shareTexts.markdown, /JPY/);

  const resZeroRate = calc.simulate({
    googlePlan: "pro",
    claudePlan: "pro",
    xPremium: false,
    exchangeRate: 0,
  });
  assert.equal(resZeroRate.costs.exchangeRate, null);
});

test("index.html contains every DOM id referenced by app.js", () => {
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  const appJs = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");

  const referencedIds = new Set();
  for (const m of appJs.matchAll(/el\("([A-Za-z0-9_-]+)"\)/g)) {
    referencedIds.add(m[1]);
  }
  const idsBlock = appJs.match(/const ids = \{([\s\S]*?)\};/);
  assert.ok(idsBlock, "ids map should exist in app.js");
  for (const m of idsBlock[1].matchAll(/:\s*"([A-Za-z0-9_-]+)"/g)) {
    referencedIds.add(m[1]);
  }

  assert.ok(referencedIds.size >= 25, "expected at least 25 DOM ids");
  for (const id of referencedIds) {
    const pattern = new RegExp(`id=["']${id}["']`);
    assert.match(html, pattern, `index.html is missing id="${id}"`);
  }
});

test("new upper tiers (Claude Ultra $200 and ChatGPT Pro 100/200/500) calculate and diagnose accurately", () => {
  assert.equal(calc.PRICE_REFERENCE_DATE, "2026-12-17");

  // Claude Ultra ($200) single
  const claudeUltra = calc.simulate({
    googlePlan: "none",
    claudePlan: "ultra",
    chatgptPlan: "none",
    xPremium: false,
    weeklyHours: 16,
    rateLimitHits: 1,
  });
  assert.equal(claudeUltra.costs.grossMonthlyUsd, 200);
  assert.equal(claudeUltra.diagnosis.code, "balanced");
  assert.match(claudeUltra.diagnosis.title, /Claude Ultra/);

  // ChatGPT Pro 100 ($100) + Claude Pro ($20) -> heavy plan recognized
  const gptPro100 = calc.simulate({
    googlePlan: "none",
    claudePlan: "pro",
    chatgptPlan: "pro100",
    xPremium: false,
    weeklyHours: 6,
    rateLimitHits: 0,
  });
  assert.equal(gptPro100.costs.grossMonthlyUsd, 120);
  assert.equal(gptPro100.diagnosis.code, "downgrade-to-pro");
  assert.equal(gptPro100.diagnosis.recommendedMonthlyUsd, 39.99);

  // ChatGPT Pro 500 ($500) + Claude Ultra ($200) with frequent rate limits -> keep current ($700) first, conditional consolidation uses extreme tier ($500 + $20 = $520)
  const extremeMulti = calc.simulate({
    googlePlan: "none",
    claudePlan: "ultra",
    chatgptPlan: "pro500",
    xPremium: false,
    weeklyHours: 20,
    rateLimitHits: 4,
  });
  assert.equal(extremeMulti.costs.grossMonthlyUsd, 700);
  assert.equal(extremeMulti.diagnosis.code, "rebalance-routing");
  assert.equal(extremeMulti.diagnosis.recommendedMonthlyUsd, 700);
  assert.match(extremeMulti.diagnosis.recommendedPlanSummary, /ChatGPT Pro 500 \(\$500\.00\).*\$520\.00/);

  // Backward compatibility: legacy chatgptPlan="pro" maps to pro200 ($200)
  const legacyGptPro = calc.simulate({
    googlePlan: "none",
    claudePlan: "none",
    chatgptPlan: "pro",
    xPremium: false,
    weeklyHours: 16,
    rateLimitHits: 1,
  });
  assert.equal(legacyGptPro.costs.plans.chatgpt.id, "pro200");
  assert.equal(legacyGptPro.costs.grossMonthlyUsd, 200);
});
