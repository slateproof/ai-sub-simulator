(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) {
    module.exports = factory();
  } else {
    root.AiSubCalculator = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // 公開USD定価（出典確認日: 2026-12-17）
  // 価格改定時や別ジャンルへのピボット時は、この設定オブジェクトを差し替えるだけで流用可能。
  const PRICE_REFERENCE_DATE = "2026-12-17";
  const WEEKS_PER_MONTH = 4.33;

  const PLANS = {
    google: {
      none: {
        id: "none",
        label: "未契約 ($0)",
        priceUsd: 0,
        tier: "none",
        includesYoutubeFamily: false,
        includesLargeStorage: false,
      },
      plus: {
        id: "plus",
        label: "Google AI Plus ($4.99/月)",
        priceUsd: 4.99,
        tier: "entry",
        includesYoutubeFamily: false,
        includesLargeStorage: false,
      },
      pro: {
        id: "pro",
        label: "Google AI Pro ($19.99/月)",
        priceUsd: 19.99,
        tier: "standard",
        includesYoutubeFamily: false,
        includesLargeStorage: true,
      },
      ultra5x: {
        id: "ultra5x",
        label: "Google AI Ultra 5x ($99.99/月)",
        priceUsd: 99.99,
        tier: "heavy",
        includesYoutubeFamily: true,
        includesLargeStorage: true,
      },
      ultra20x: {
        id: "ultra20x",
        label: "Google AI Ultra 20x ($199.99/月)",
        priceUsd: 199.99,
        tier: "extreme",
        includesYoutubeFamily: true,
        includesLargeStorage: true,
      },
    },
    claude: {
      none: { id: "none", label: "未契約 ($0)", priceUsd: 0, tier: "none" },
      pro: { id: "pro", label: "Claude Pro ($20.00/月)", priceUsd: 20, tier: "standard" },
      max: { id: "max", label: "Claude Max ($100.00/月)", priceUsd: 100, tier: "heavy" },
      ultra: { id: "ultra", label: "Claude Ultra ($200.00/月)", priceUsd: 200, tier: "extreme" },
    },
    chatgpt: {
      none: { id: "none", label: "未契約 ($0)", priceUsd: 0, tier: "none" },
      plus: { id: "plus", label: "ChatGPT Plus ($20.00/月)", priceUsd: 20, tier: "standard" },
      pro100: { id: "pro100", label: "ChatGPT Pro 100 ($100.00/月)", priceUsd: 100, tier: "heavy" },
      pro200: { id: "pro200", label: "ChatGPT Pro 200 ($200.00/月)", priceUsd: 200, tier: "extreme" },
      pro500: { id: "pro500", label: "ChatGPT Pro 500 ($500.00/月)", priceUsd: 500, tier: "extreme" },
    },
    xPremium: {
      priceUsd: 30,
      label: "X Premium ($30.00/月)",
    },
  };

  const BENEFIT_DEFAULTS = {
    youtubeFamilyUsd: 22.99,
    cloudStorageUsd: 9.99,
  };

  const PRESETS = {
    full: {
      id: "full",
      label: "フル併用 ($149.99/月)",
      googlePlan: "ultra5x",
      claudePlan: "pro",
      chatgptPlan: "none",
      xPremium: true,
      customUsd: 0,
      weeklyHours: 16,
      rateLimitHits: 1,
    },
    midTwoVendor: {
      id: "midTwoVendor",
      label: "中間整理A ($119.99/月)",
      googlePlan: "ultra5x",
      claudePlan: "pro",
      chatgptPlan: "none",
      xPremium: false,
      customUsd: 0,
      weeklyHours: 15,
      rateLimitHits: 1,
    },
    midUltraOnly: {
      id: "midUltraOnly",
      label: "中間整理B ($99.99/月)",
      googlePlan: "ultra5x",
      claudePlan: "none",
      chatgptPlan: "none",
      xPremium: false,
      customUsd: 0,
      weeklyHours: 14,
      rateLimitHits: 1,
    },
    optimizedWithX: {
      id: "optimizedWithX",
      label: "適正化・X併用 ($69.99/月)",
      googlePlan: "pro",
      claudePlan: "pro",
      chatgptPlan: "none",
      xPremium: true,
      customUsd: 0,
      weeklyHours: 8,
      rateLimitHits: 1,
    },
    minimalTwoVendor: {
      id: "minimalTwoVendor",
      label: "最小2社併用 ($39.99/月)",
      googlePlan: "pro",
      claudePlan: "pro",
      chatgptPlan: "none",
      xPremium: false,
      customUsd: 0,
      weeklyHours: 6,
      rateLimitHits: 0,
    },
  };

  function clampNumber(value, min, max, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num)) {
      return fallback;
    }
    if (num < min) return min;
    if (num > max) return max;
    return num;
  }

  function round2(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  function round1(value) {
    return Math.round((value + Number.EPSILON) * 10) / 10;
  }

  function ceilDivUsd(targetUsd, unitUsd) {
    const targetCents = Math.round(round2(targetUsd) * 100);
    const unitCents = Math.round(round2(unitUsd) * 100);
    if (targetCents <= 0 || unitCents <= 0) {
      return 0;
    }
    return Math.floor((targetCents + unitCents - 1) / unitCents);
  }

  function normalizeUsageSplit(designPct, dailyPct, reviewPct) {
    const d = clampNumber(designPct, 0, 100, 15);
    const w = clampNumber(dailyPct, 0, 100, 70);
    const r = clampNumber(reviewPct, 0, 100, 15);
    const sum = d + w + r;
    if (sum <= 0) {
      return { designPct: 15, dailyPct: 70, reviewPct: 15 };
    }
    const normDesign = round1((d / sum) * 100);
    const normDaily = round1((w / sum) * 100);
    const normReview = round1(Math.max(0, 100 - normDesign - normDaily));
    return {
      designPct: normDesign,
      dailyPct: normDaily,
      reviewPct: normReview,
    };
  }

  function computeCosts(input) {
    const google = PLANS.google[input.googlePlan] || PLANS.google.none;
    const claude = PLANS.claude[input.claudePlan] || PLANS.claude.none;
    const normalizedChatgptKey = input.chatgptPlan === "pro" ? "pro200" : input.chatgptPlan;
    const chatgpt = PLANS.chatgpt[normalizedChatgptKey] || PLANS.chatgpt.none;
    const xPremiumUsd = input.xPremium ? PLANS.xPremium.priceUsd : 0;
    const customUsd = clampNumber(input.customUsd, 0, 2000, 0);

    const grossMonthlyUsd = round2(
      google.priceUsd + claude.priceUsd + chatgpt.priceUsd + xPremiumUsd + customUsd
    );
    const grossAnnualUsd = round2(grossMonthlyUsd * 12);

    // 付帯特典の重複控除（実際に特典を含むGoogleプラン契約時のみ適用し、Googleプラン額を上限にクランプ）
    const ytCreditInput = clampNumber(
      input.youtubeFamilyUsd,
      0,
      100,
      BENEFIT_DEFAULTS.youtubeFamilyUsd
    );
    const storageCreditInput = clampNumber(
      input.cloudStorageUsd,
      0,
      100,
      BENEFIT_DEFAULTS.cloudStorageUsd
    );

    const appliedYoutubeCreditUsd =
      input.deductYoutubeFamily && google.includesYoutubeFamily ? ytCreditInput : 0;
    const appliedStorageCreditUsd =
      input.deductCloudStorage && google.includesLargeStorage ? storageCreditInput : 0;

    const rawBenefitDeductionUsd = round2(appliedYoutubeCreditUsd + appliedStorageCreditUsd);
    const benefitDeductionUsd = round2(Math.min(rawBenefitDeductionUsd, google.priceUsd));
    const netAiMonthlyUsd = round2(Math.max(0, grossMonthlyUsd - benefitDeductionUsd));
    const netAiAnnualUsd = round2(netAiMonthlyUsd * 12);

    const weeklyHours = clampNumber(input.weeklyHours, 1, 80, 14);
    const monthlyHours = round2(weeklyHours * WEEKS_PER_MONTH);
    const hourlyGrossUsd = monthlyHours > 0 ? round2(grossMonthlyUsd / monthlyHours) : 0;
    const hourlyNetUsd = monthlyHours > 0 ? round2(netAiMonthlyUsd / monthlyHours) : 0;

    const parsedRate =
      input.exchangeRate === "" || input.exchangeRate === null || input.exchangeRate === undefined
        ? null
        : Number(input.exchangeRate);
    const exchangeRate =
      parsedRate !== null && Number.isFinite(parsedRate) && parsedRate > 0
        ? clampNumber(parsedRate, 1, 1000, null)
        : null;

    return {
      plans: {
        google,
        claude,
        chatgpt,
        xPremiumUsd,
        customUsd,
      },
      grossMonthlyUsd,
      grossAnnualUsd,
      appliedYoutubeCreditUsd: round2(appliedYoutubeCreditUsd),
      appliedStorageCreditUsd: round2(appliedStorageCreditUsd),
      benefitDeductionUsd,
      netAiMonthlyUsd,
      netAiAnnualUsd,
      weeklyHours,
      monthlyHours,
      hourlyGrossUsd,
      hourlyNetUsd,
      exchangeRate,
    };
  }

  function diagnoseConfiguration(input, costs) {
    const rateLimitHits = clampNumber(input.rateLimitHits, 0, 30, 0);
    const usage = normalizeUsageSplit(input.designPct, input.dailyPct, input.reviewPct);

    const isHeavyTier = function (tier) {
      return tier === "heavy" || tier === "extreme";
    };

    const hasHeavyPlan =
      isHeavyTier(costs.plans.google.tier) ||
      isHeavyTier(costs.plans.claude.tier) ||
      isHeavyTier(costs.plans.chatgpt.tier);

    const hasUltra =
      costs.plans.google.id === "ultra5x" || costs.plans.google.id === "ultra20x";

    const heavyPlans = [];
    if (isHeavyTier(costs.plans.google.tier)) {
      heavyPlans.push(costs.plans.google);
    }
    if (isHeavyTier(costs.plans.claude.tier)) {
      heavyPlans.push(costs.plans.claude);
    }
    if (isHeavyTier(costs.plans.chatgpt.tier)) {
      heavyPlans.push(costs.plans.chatgpt);
    }
    const heavyCount = heavyPlans.length;
    const heavyPlanNames = heavyPlans.map(function (p) {
      return p.label.replace(/\s*\([^)]*\)$/, "");
    });
    const activeAiVendors = [
      costs.plans.google.priceUsd > 0,
      costs.plans.claude.priceUsd > 0,
      costs.plans.chatgpt.priceUsd > 0,
    ].filter(Boolean).length;

    const xCost = costs.plans.xPremiumUsd;
    const customCost = costs.plans.customUsd;
    const aiCoreMonthlyUsd = round2(
      costs.plans.google.priceUsd + costs.plans.claude.priceUsd + costs.plans.chatgpt.priceUsd
    );
    const minimalTwoVendorUsd = round2(PLANS.google.pro.priceUsd + PLANS.claude.pro.priceUsd); // $39.99
    const ultraPlusClaudeUsd = round2(PLANS.google.ultra5x.priceUsd + PLANS.claude.pro.priceUsd); // $119.99
    const customSuffix =
      customCost > 0 ? ` + その他補助枠 ($${customCost.toFixed(2)}据え置き)` : "";
    const keepExtrasNote =
      xCost > 0 || customCost > 0
        ? "（※ X Premium・その他補助枠は別途ROI確認前提で据え置き計上）"
        : "";

    let code = "balanced";
    let badge = "適正レンジ";
    let severity = "ok";
    let title = "現在の構成は稼働量とおおむね合致しています";
    let recommendedMonthlyUsd = costs.grossMonthlyUsd;
    let recommendedPlanSummary = "現在のプランを維持しつつ、四半期ごとに消化率を点検";
    let reasons = [];
    let actions = [];

    if (costs.grossMonthlyUsd === 0) {
      code = "no-plan";
      badge = "未契約";
      severity = "info";
      title = "まずは最小2社併用または単体Proから小さく検証";
      recommendedMonthlyUsd = minimalTwoVendorUsd;
      recommendedPlanSummary = "Google AI Pro ($19.99) + Claude Pro ($20.00) = $39.99/月";
      reasons = [
        "現在は有料プランが選択されていません。",
        "週数時間〜10時間未満の実務であれば、上位枠よりPro帯での相性確認が低リスクです。",
      ];
      actions = [
        "まずは月額$19.99〜$39.99帯で1か月運用し、制限到達回数を計測する。",
      ];
    } else if (costs.weeklyHours < 4 && rateLimitHits === 0 && costs.grossMonthlyUsd >= 30) {
      code = "api-payg";
      badge = "API従量 / 縮小候補";
      severity = "warn";
      const recommendedAiCoreUsd = Math.min(aiCoreMonthlyUsd, 20);
      recommendedMonthlyUsd = round2(recommendedAiCoreUsd + xCost + customCost);
      if (aiCoreMonthlyUsd > 20) {
        title = "API従量課金またはPro単体 ($19.99〜$20/月) への切替を推奨";
        recommendedPlanSummary =
          `AI本体をPro単体 ($${recommendedAiCoreUsd.toFixed(2)}/月) またはAPI従量課金へ縮小` +
          `${xCost > 0 ? " + X Premium ($30.00据え置き)" : ""}${customSuffix}`;
      } else {
        title = "低稼働のためX Premium・補助枠を含めた固定費の棚卸しを推奨";
        recommendedPlanSummary =
          `現在のAI本体 ($${recommendedAiCoreUsd.toFixed(2)}/月) を維持しつつ、X Premium・その他補助枠の継続可否を点検（据え置き時$${recommendedMonthlyUsd.toFixed(2)}/月）`;
      }
      reasons = [
        `週${costs.weeklyHours}時間（月約${costs.monthlyHours}時間）かつ制限到達0回に対して月額$${costs.grossMonthlyUsd.toFixed(2)}は固定費過多になりやすい水準です。`,
        `1時間あたり実質コストが$${costs.hourlyNetUsd.toFixed(2)}/hまで膨らんでいます。`,
      ];
      actions = [
        `使っていないAIサブスクを整理し、単体Proか使った分だけ払うAPI従量課金へ切り替える${keepExtrasNote}。`,
        "X Premium ($30/月) やその他補助枠を契約中の場合は、30日間の情報収集・実務ROIを個別に確認して継続可否を判断する。",
      ];
    } else if (hasHeavyPlan && costs.weeklyHours < 10 && rateLimitHits <= 1) {
      code = "downgrade-to-pro";
      badge = "適正化余地あり";
      severity = "warn";
      title = "Pro × 2社併用 ($39.99/月帯) へのダウングレードを推奨";
      recommendedMonthlyUsd = round2(minimalTwoVendorUsd + xCost + customCost);
      const proBaseLabel =
        xCost > 0
          ? "Google AI Pro ($19.99) + Claude Pro ($20) + X Premium ($30)"
          : "Google AI Pro ($19.99) + Claude Pro ($20)";
      recommendedPlanSummary = `${proBaseLabel}${customSuffix} = $${recommendedMonthlyUsd.toFixed(2)}/月`;
      reasons = [
        `週${costs.weeklyHours}時間・制限ストレス週${rateLimitHits}回以下であれば、上位大容量枠を消化しきれない可能性が高いです。`,
        "利用者の声59件の傾向でも、単一タスク中心や日次数時間までの開発はPro帯で十分という報告が多く見られます。",
      ];
      actions = [
        "上位プランをPro帯へ戻し、日常実働と別会社レビューの2社体制（$39.99/月〜）でAI固定費を圧縮する。",
        "2か月連続で枠の消化率が20%未満なら、迷わずProへ適正化するルールを適用する。",
      ];
    } else if (hasHeavyPlan && rateLimitHits >= 3) {
      code = "rebalance-routing";
      badge = "配分ミス警告";
      severity = "alert";
      const activeHeavyLabel = heavyPlanNames.join("・");
      title = `${activeHeavyLabel}契約中なのに制限多発：モデル消費倍率の分業見直しが必須`;
      recommendedMonthlyUsd = costs.grossMonthlyUsd;
      recommendedPlanSummary =
        activeAiVendors >= 2
          ? `現在の契約構成（${activeHeavyLabel}併用・$${costs.grossMonthlyUsd.toFixed(2)}/月）を維持し、日常7〜8割を大容量主力モデルへ寄せる`
          : `現在の契約構成（${activeHeavyLabel}・$${costs.grossMonthlyUsd.toFixed(2)}/月）を維持し、上位枠の追加購入前にモデル分業を見直す`;
      reasons = [
        `${activeHeavyLabel}を契約しながら週${rateLimitHits}回も制限に詰まっている場合、高推論モデルの常時並列や消費倍率の高いモデル固定で枠を急消費している可能性が高いです。`,
        "上位プランをさらに買い足したり契約変更したりする前に、日常実働の70〜80%を大容量主力モデルへ寄せるだけで制限ストレスは大幅に減ります。",
      ];
      actions = [
        "設計・重要監査（5〜10%）：高推論モデルに限定する。",
        "日常の実装・調査・執筆（70〜80%）：大容量主力モデルを主軸にする。",
        activeAiVendors >= 2
          ? "別会社監査・難所修正（10〜15%）：別会社のPro帯上位モデルをピンポイント投入する。"
          : "単一ベンダーで高負荷が続く場合は、モデル分業を定着させたうえで必要に応じて別会社Pro ($20) の併用を検討する。",
      ];
    } else if (!hasHeavyPlan && (costs.weeklyHours >= 12 || rateLimitHits >= 3)) {
      code = "upgrade-ultra-split";
      badge = "上位枠の検討ライン";
      severity = "info";
      title = "Ultra 5x + Claude Pro併用（日常7〜8割を大容量主力モデル寄せ）が報われやすい水準";
      recommendedMonthlyUsd = round2(ultraPlusClaudeUsd + xCost + customCost);
      const upBaseLabel =
        xCost > 0
          ? "Google AI Ultra 5x ($99.99) + Claude Pro ($20) + X Premium ($30)"
          : "Google AI Ultra 5x ($99.99) + Claude Pro ($20)";
      recommendedPlanSummary = `${upBaseLabel}${customSuffix} = $${recommendedMonthlyUsd.toFixed(2)}/月`;
      reasons = [
        `週${costs.weeklyHours}時間の継続稼働、または週${rateLimitHits}回の制限中断は、Pro帯の天井に当たり始めるゾーンです。`,
        "Ultra 5xを足す場合は、日常実働の7〜8割を大容量主力モデルへ寄せて初めて投資回収できます。",
      ];
      actions = [
        "Ultra 5xへ上げる前に、付帯特典（YouTubeファミリー・大容量ストレージ）の重複控除を含めた純増コストを確認する。",
        "Proのまま改善したい場合は、不要なチャット長文化を防ぎ、行数上限つきの状態メモへ切り替える。",
      ];
    } else if (hasUltra && costs.plans.claude.id === "none" && costs.plans.chatgpt.id === "none") {
      code = "ultra-single";
      badge = "1社一本化構成";
      severity = "ok";
      const googlePlanName = costs.plans.google.label.replace(/\s*\([^)]*\)$/, "");
      title = `${googlePlanName} 1社一本化：コスト効率は良好（重要成果物の監査方針のみ確認）`;
      recommendedMonthlyUsd = costs.grossMonthlyUsd;
      recommendedPlanSummary = `${costs.plans.google.label}${customSuffix}維持（必要時のみ別会社Pro $20を追加）`;
      reasons = [
        `週${costs.weeklyHours}時間の稼働に対して${googlePlanName}への1社一本化でシンプルに運用できています。`,
        "別会社AIによるクロスレビューが不要な段階なら、このまま月額を抑える判断は合理的です。",
      ];
      actions = [
        "公開記事や本番コードの品質監査を強化したくなったタイミングで別会社Pro ($20) の追加を検討する。",
      ];
    } else {
      code = "balanced";
      badge = "適正レンジ";
      severity = "ok";
      const activeHeavyLabel = heavyPlanNames.join("・");
      if (hasHeavyPlan && activeAiVendors >= 2) {
        title = `${activeHeavyLabel}維持＋別会社のモデル併用（日常7〜8割を大容量主力枠へ寄せる運用）が妥当`;
        recommendedPlanSummary = `${activeHeavyLabel}${customSuffix}を維持（日常実働70〜80%を大容量枠・別会社枠を監査に集中）`;
      } else if (hasHeavyPlan) {
        title = `${activeHeavyLabel} 1社一本化：稼働量に対してバランス良好（別会社監査の要否のみ確認）`;
        recommendedPlanSummary = `${activeHeavyLabel}${customSuffix}を維持（重要成果物の別会社監査が必要になったら$20帯を追加）`;
      } else {
        title = "現在のPro帯ベース構成は稼働量に対してバランス良好です";
        recommendedPlanSummary = `現在のPro帯構成${customSuffix}を維持（制限が週3回を超えたら上位枠を再検討）`;
      }
      recommendedMonthlyUsd = costs.grossMonthlyUsd;
      reasons = [
        `週${costs.weeklyHours}時間稼働・制限到達週${rateLimitHits}回・実質時間単価$${costs.hourlyNetUsd.toFixed(2)}/hは健全な範囲です。`,
        `用途配分（設計${usage.designPct}% / 日常実働${usage.dailyPct}% / 文章・レビュー${usage.reviewPct}%）に応じて役割を固定すると枠の持ちが安定します。`,
      ];
      actions = [
        "毎月末に「上位枠の消化率が20%を割っていないか」「制限到達が増えていないか」の2点だけ確認する。",
      ];
    }

    // 複数上位プラン重複（例: Ultra + Claude Max + ChatGPT Pro）への追加注意
    // 低稼働の縮小判定（api-payg / downgrade-to-pro）は上書きせず、重複による圧縮余地のみ補足する
    if (heavyCount >= 2) {
      if (code === "api-payg" || code === "downgrade-to-pro") {
        reasons.unshift(
          `${heavyCount}社の上位プラン（${heavyPlanNames.join(" / ")}）が重複しており、稼働量に対して未消化枠が大きいため縮小効果が特に大きい状態です。`
        );
      } else {
        const sortedHeavyPlans = heavyPlans.slice().sort(function (a, b) {
          return a.priceUsd - b.priceUsd;
        });
        const hasExtremePlan = heavyPlans.some(function (p) {
          return p.tier === "extreme";
        });
        const primaryHeavyPlan =
          code === "rebalance-routing" && hasExtremePlan
            ? sortedHeavyPlans[sortedHeavyPlans.length - 1]
            : sortedHeavyPlans[0];
        const primaryHeavyName = primaryHeavyPlan.label.replace(/\s*\([^)]*\)$/, "");
        const primaryHeavyUsd = primaryHeavyPlan.priceUsd;
        const consolidatedAiUsd = round2(primaryHeavyUsd + 20);
        const consolidatedMonthlyUsd = round2(
          Math.min(costs.grossMonthlyUsd, consolidatedAiUsd + xCost + customCost)
        );
        const consolidatedSummary =
          `主力1社のみ${primaryHeavyName} ($${primaryHeavyUsd.toFixed(2)}) + 監査用1社をPro ($20)` +
          `${xCost > 0 ? " + X Premium ($30)" : ""}${customSuffix} = $${consolidatedMonthlyUsd.toFixed(2)}/月`;

        if (code === "rebalance-routing") {
          // 制限多発時は今すぐの削減を同時提示せず、まず現行構成のまま分業見直し→落ち着いた後の条件付き集約へ整理
          recommendedMonthlyUsd = costs.grossMonthlyUsd;
          recommendedPlanSummary =
            `まずは現行構成（${heavyPlanNames.join("・")}・$${costs.grossMonthlyUsd.toFixed(2)}/月）を維持してモデル分業を見直す` +
            `（制限が週1回以下へ落ち着いたら、${consolidatedSummary}への集約を検討）`;
          reasons.unshift(
            `${heavyCount}社の上位プラン（${heavyPlanNames.join(" / ")}）を同時契約していますが、制限が多発している段階での即座なダウングレードは作業停止リスクがあります。`
          );
          actions.push(
            `分業見直しで制限到達が週1回以下へ落ち着いた後、${primaryHeavyName} ($${primaryHeavyUsd.toFixed(2)}) へ主力を集約し、別会社を$20帯へ落として月額$${consolidatedMonthlyUsd.toFixed(2)}へ圧縮する。`
          );
        } else {
          recommendedMonthlyUsd = consolidatedMonthlyUsd;
          badge = "上位枠重複注意";
          severity = "warn";
          title = "複数社の上位プランが重複：1社を主力大容量・他社をPro帯へ絞る余地あり";
          recommendedPlanSummary = consolidatedSummary;
          reasons.unshift(
            `${heavyCount}社の上位プラン（${heavyPlanNames.join(" / ")}）を同時契約しており、月額$${costs.grossMonthlyUsd.toFixed(2)}のうち未消化枠が発生しやすい状態です。`
          );
          actions.unshift(
            `主力実働を${primaryHeavyName} ($${primaryHeavyUsd.toFixed(2)}) へ集約し、別会社は$20帯の監査・難所専用に落とす。`
          );
        }
      }
    }

    const monthlySavingsUsd = round2(Math.max(0, costs.grossMonthlyUsd - recommendedMonthlyUsd));
    const annualSavingsUsd = round2(monthlySavingsUsd * 12);
    const savingsPct =
      costs.grossMonthlyUsd > 0 ? round1((monthlySavingsUsd / costs.grossMonthlyUsd) * 100) : 0;

    return {
      code,
      badge,
      severity,
      title,
      recommendedMonthlyUsd: round2(recommendedMonthlyUsd),
      recommendedPlanSummary,
      monthlySavingsUsd,
      annualSavingsUsd,
      savingsPct,
      usage,
      rateLimitHits,
      reasons,
      actions,
    };
  }

  function computeBreakeven(input, costs, diagnosis) {
    const targetMode = input.breakevenTargetMode || "currentGross";
    let targetMonthlyUsd = costs.grossMonthlyUsd;
    let targetLabel = "現在の契約合計（定価ベース）";

    if (targetMode === "currentNet") {
      targetMonthlyUsd = costs.netAiMonthlyUsd;
      targetLabel = "付帯特典控除後の実質AI純コスト";
    } else if (targetMode === "recommended") {
      targetMonthlyUsd = diagnosis.recommendedMonthlyUsd;
      targetLabel = "推奨適正化構成の月額";
    } else if (targetMode === "preset149") {
      targetMonthlyUsd = 149.99;
      targetLabel = "基準プリセット：フル併用構成 ($149.99/月)";
    } else if (targetMode === "preset69") {
      targetMonthlyUsd = 69.99;
      targetLabel = "基準プリセット：適正化構成 ($69.99/月)";
    }

    // 1. 時短回収
    const hourlyValueUsd = clampNumber(input.hourlyValueUsd, 1, 1000, 25);
    const timeSavedHoursNeeded =
      targetMonthlyUsd > 0 ? round2(targetMonthlyUsd / hourlyValueUsd) : 0;
    const timeSavedWeeklyHoursNeeded = round2(timeSavedHoursNeeded / WEEKS_PER_MONTH);
    const timeSavedRatioOfUsagePct =
      costs.monthlyHours > 0 ? round1((timeSavedHoursNeeded / costs.monthlyHours) * 100) : 0;

    // 2. 低単価デジタル商品（販売手数料・決済手数料控除後の手取りベースで過小見積もりを防止）
    //    必要件数は丸め前（セント整数）で切り上げ、$40.01 / $10 -> 4件のような1件不足を防ぐ
    const productPriceUsd = clampNumber(input.productPriceUsd, 1, 500, 9);
    const platformFeePct = clampNumber(input.platformFeePct, 0, 50, 15);
    const productNetUnitUsd = round2(productPriceUsd * (1 - platformFeePct / 100));
    const productSalesExact =
      targetMonthlyUsd > 0 && productNetUnitUsd > 0
        ? round2(targetMonthlyUsd / productNetUnitUsd)
        : 0;
    const productSalesNeeded = ceilDivUsd(targetMonthlyUsd, productNetUnitUsd);
    const productNaiveSalesNeeded = ceilDivUsd(targetMonthlyUsd, productPriceUsd);

    // 3. ASP / 紹介成果（確定報酬ベース）
    const aspUnitUsd = clampNumber(input.aspUnitUsd, 1, 500, 10);
    const aspConversionsExact =
      targetMonthlyUsd > 0 && aspUnitUsd > 0 ? round2(targetMonthlyUsd / aspUnitUsd) : 0;
    const aspConversionsNeeded = ceilDivUsd(targetMonthlyUsd, aspUnitUsd);

    // 4. 組み合わせ回収試算（ASP紹介報酬 ＋ 低単価デジタル商品）
    const mixProductCount = clampNumber(input.mixProductCount, 0, 500, 5);
    const mixAspCount = clampNumber(input.mixAspCount, 0, 500, 5);
    const mixProductRevenueUsd = round2(mixProductCount * productNetUnitUsd);
    const mixAspRevenueUsd = round2(mixAspCount * aspUnitUsd);
    const mixTotalRevenueUsd = round2(mixProductRevenueUsd + mixAspRevenueUsd);
    const mixCoveragePct =
      targetMonthlyUsd > 0 ? round1((mixTotalRevenueUsd / targetMonthlyUsd) * 100) : 100;
    const mixSurplusUsd = round2(mixTotalRevenueUsd - targetMonthlyUsd);

    return {
      targetMode,
      targetLabel,
      targetMonthlyUsd: round2(targetMonthlyUsd),
      hourlyValueUsd,
      timeSavedHoursNeeded,
      timeSavedWeeklyHoursNeeded,
      timeSavedRatioOfUsagePct,
      productPriceUsd,
      platformFeePct,
      productNetUnitUsd,
      productSalesExact,
      productSalesNeeded,
      productNaiveSalesNeeded,
      aspUnitUsd,
      aspConversionsExact,
      aspConversionsNeeded,
      mixProductCount,
      mixAspCount,
      mixProductRevenueUsd,
      mixAspRevenueUsd,
      mixTotalRevenueUsd,
      mixCoveragePct,
      mixSurplusUsd,
    };
  }

  function formatUsd(amount) {
    return `$${round2(amount).toFixed(2)}`;
  }

  function formatOptionalJpy(amountUsd, exchangeRate) {
    if (!exchangeRate || !Number.isFinite(exchangeRate) || exchangeRate <= 0) {
      return "";
    }
    const jpy = Math.round(amountUsd * exchangeRate);
    return ` (約${jpy.toLocaleString("en-US")} JPY)`;
  }

  function buildShareTexts(result) {
    const { costs, diagnosis, breakeven } = result;
    const fx = costs.exchangeRate;

    const selectedLines = [];
    if (costs.plans.google.priceUsd > 0) selectedLines.push(costs.plans.google.label);
    if (costs.plans.claude.priceUsd > 0) selectedLines.push(costs.plans.claude.label);
    if (costs.plans.chatgpt.priceUsd > 0) selectedLines.push(costs.plans.chatgpt.label);
    if (costs.plans.xPremiumUsd > 0) selectedLines.push(PLANS.xPremium.label);
    if (costs.plans.customUsd > 0) selectedLines.push(`その他補助枠 (${formatUsd(costs.plans.customUsd)}/月)`);

    const planText = selectedLines.length > 0 ? selectedLines.join(" / ") : "未契約";

    const markdown = [
      "## AIサブスク損益分岐シミュレーション結果",
      "",
      `- **選択プラン**: ${planText}`,
      `- **月額合計（公開USD定価）**: ${formatUsd(costs.grossMonthlyUsd)}/月${formatOptionalJpy(costs.grossMonthlyUsd, fx)}（年額${formatUsd(costs.grossAnnualUsd)}）`,
      `- **付帯特典控除後の実質AI純コスト**: ${formatUsd(costs.netAiMonthlyUsd)}/月（控除額${formatUsd(costs.benefitDeductionUsd)}）`,
      `- **稼働条件**: 週${costs.weeklyHours}時間（月約${costs.monthlyHours}時間）／ 実質単価${formatUsd(costs.hourlyNetUsd)}/h ／ 制限ストレス 週${diagnosis.rateLimitHits}回`,
      `- **診断判定（${diagnosis.badge}）**: ${diagnosis.title}`,
      `- **推奨構成**: ${diagnosis.recommendedPlanSummary}（削減見込み${formatUsd(diagnosis.monthlySavingsUsd)}/月・${diagnosis.savingsPct}%）`,
      `- **自己回収の目安（対象: ${formatUsd(breakeven.targetMonthlyUsd)}/月）**:`,
      `  - 時短回収（${formatUsd(breakeven.hourlyValueUsd)}/h換算）: 月${breakeven.timeSavedHoursNeeded}時間（週${breakeven.timeSavedWeeklyHoursNeeded}時間）`,
      `  - 低単価商品回収（定価${formatUsd(breakeven.productPriceUsd)}・手数料${breakeven.platformFeePct}%控除後手取り${formatUsd(breakeven.productNetUnitUsd)}）: 月${breakeven.productSalesNeeded}件`,
      `  - 紹介・ASP確定報酬（${formatUsd(breakeven.aspUnitUsd)}/件）: 月${breakeven.aspConversionsNeeded}件`,
      "",
      `_※ 公開USD定価ベース（参照確認日: ${PRICE_REFERENCE_DATE}）。最新価格は各社公式ページを確認してください。_`,
    ].join("\n");

    const sns = [
      `AIサブスク損益分岐を試算：`,
      `月額${formatUsd(costs.grossMonthlyUsd)}（特典控除後${formatUsd(costs.netAiMonthlyUsd)} / 実質${formatUsd(costs.hourlyNetUsd)}/h）`,
      `判定：【${diagnosis.badge}】${diagnosis.title}`,
      `回収ライン（${formatUsd(breakeven.targetMonthlyUsd)}/月）：時短 月${breakeven.timeSavedHoursNeeded}h ／ 手取り${formatUsd(breakeven.productNetUnitUsd)}商品 月${breakeven.productSalesNeeded}件 ／ 紹介 月${breakeven.aspConversionsNeeded}件`,
      `#AIサブスク #マルチAI`,
    ].join("\n");

    return { markdown, sns };
  }

  function simulate(rawInput) {
    const input = Object.assign(
      {
        googlePlan: "ultra5x",
        claudePlan: "pro",
        chatgptPlan: "none",
        xPremium: true,
        customUsd: 0,
        exchangeRate: "",
        deductYoutubeFamily: false,
        youtubeFamilyUsd: BENEFIT_DEFAULTS.youtubeFamilyUsd,
        deductCloudStorage: false,
        cloudStorageUsd: BENEFIT_DEFAULTS.cloudStorageUsd,
        weeklyHours: 14,
        designPct: 15,
        dailyPct: 70,
        reviewPct: 15,
        rateLimitHits: 1,
        breakevenTargetMode: "currentGross",
        hourlyValueUsd: 25,
        productPriceUsd: 9,
        platformFeePct: 15,
        aspUnitUsd: 10,
        mixProductCount: 5,
        mixAspCount: 5,
      },
      rawInput || {}
    );

    const costs = computeCosts(input);
    const diagnosis = diagnoseConfiguration(input, costs);
    const breakeven = computeBreakeven(input, costs, diagnosis);
    const result = {
      priceReferenceDate: PRICE_REFERENCE_DATE,
      input,
      costs,
      diagnosis,
      breakeven,
    };
    result.shareTexts = buildShareTexts(result);
    return result;
  }

  return {
    PRICE_REFERENCE_DATE,
    WEEKS_PER_MONTH,
    PLANS,
    BENEFIT_DEFAULTS,
    PRESETS,
    normalizeUsageSplit,
    computeCosts,
    diagnoseConfiguration,
    computeBreakeven,
    formatUsd,
    formatOptionalJpy,
    buildShareTexts,
    simulate,
  };
});
