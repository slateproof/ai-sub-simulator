(function () {
  "use strict";

  const calc = window.AiSubCalculator;
  if (!calc) {
    return;
  }

  const ids = {
    googlePlan: "googlePlan",
    claudePlan: "claudePlan",
    chatgptPlan: "chatgptPlan",
    xPremium: "xPremium",
    customUsd: "customUsd",
    exchangeRate: "exchangeRate",
    deductYoutubeFamily: "deductYoutubeFamily",
    youtubeFamilyUsd: "youtubeFamilyUsd",
    deductCloudStorage: "deductCloudStorage",
    cloudStorageUsd: "cloudStorageUsd",
    weeklyHours: "weeklyHours",
    rateLimitHits: "rateLimitHits",
    designPct: "designPct",
    dailyPct: "dailyPct",
    reviewPct: "reviewPct",
    breakevenTargetMode: "breakevenTargetMode",
    hourlyValueUsd: "hourlyValueUsd",
    productPriceUsd: "productPriceUsd",
    platformFeePct: "platformFeePct",
    aspUnitUsd: "aspUnitUsd",
    mixProductCount: "mixProductCount",
    mixAspCount: "mixAspCount",
  };

  function el(id) {
    return document.getElementById(id);
  }

  function readInput() {
    const rateRaw = el(ids.exchangeRate).value.trim();
    return {
      googlePlan: el(ids.googlePlan).value,
      claudePlan: el(ids.claudePlan).value,
      chatgptPlan: el(ids.chatgptPlan).value,
      xPremium: el(ids.xPremium).checked,
      customUsd: el(ids.customUsd).value,
      exchangeRate: rateRaw === "" ? "" : Number(rateRaw),
      deductYoutubeFamily: el(ids.deductYoutubeFamily).checked,
      youtubeFamilyUsd: el(ids.youtubeFamilyUsd).value,
      deductCloudStorage: el(ids.deductCloudStorage).checked,
      cloudStorageUsd: el(ids.cloudStorageUsd).value,
      weeklyHours: el(ids.weeklyHours).value,
      rateLimitHits: el(ids.rateLimitHits).value,
      designPct: el(ids.designPct).value,
      dailyPct: el(ids.dailyPct).value,
      reviewPct: el(ids.reviewPct).value,
      breakevenTargetMode: el(ids.breakevenTargetMode).value,
      hourlyValueUsd: el(ids.hourlyValueUsd).value,
      productPriceUsd: el(ids.productPriceUsd).value,
      platformFeePct: el(ids.platformFeePct).value,
      aspUnitUsd: el(ids.aspUnitUsd).value,
      mixProductCount: el(ids.mixProductCount).value,
      mixAspCount: el(ids.mixAspCount).value,
    };
  }

  function renderList(listEl, items) {
    listEl.textContent = "";
    items.forEach(function (item) {
      const li = document.createElement("li");
      li.textContent = item;
      listEl.appendChild(li);
    });
  }

  function renderCostBars(result) {
    const container = el("costComparisonBars");
    container.textContent = "";

    const rows = [
      {
        label: "現在の契約合計（定価）",
        value: result.costs.grossMonthlyUsd,
        cls: "",
      },
      {
        label: "付帯特典控除後の実質AI純コスト",
        value: result.costs.netAiMonthlyUsd,
        cls: "is-net",
      },
      {
        label: "診断による推奨構成",
        value: result.diagnosis.recommendedMonthlyUsd,
        cls: "is-recommended",
      },
      {
        label: "参考基準：最小2社併用 (Google Pro + Claude Pro)",
        value: 39.99,
        cls: "is-baseline",
      },
    ];

    const maxVal = Math.max(
      40,
      ...rows.map(function (r) {
        return r.value;
      })
    );
    const fx = result.costs.exchangeRate;

    rows.forEach(function (row) {
      const pct = Math.min(100, (row.value / maxVal) * 100);
      const wrap = document.createElement("div");

      const head = document.createElement("div");
      head.className = "bar-item-head";

      const labelSpan = document.createElement("span");
      labelSpan.textContent = row.label;

      const valStrong = document.createElement("strong");
      valStrong.textContent =
        calc.formatUsd(row.value) + "/月" + calc.formatOptionalJpy(row.value, fx);

      head.appendChild(labelSpan);
      head.appendChild(valStrong);

      const track = document.createElement("div");
      track.className = "bar-track";

      const fill = document.createElement("div");
      fill.className = "bar-fill " + row.cls;
      fill.style.width = pct.toFixed(1) + "%";

      track.appendChild(fill);
      wrap.appendChild(head);
      wrap.appendChild(track);
      container.appendChild(wrap);
    });
  }

  let latestResult = null;

  function updateUI() {
    const input = readInput();
    const result = calc.simulate(input);
    latestResult = result;

    const { costs, diagnosis, breakeven } = result;
    const fx = costs.exchangeRate;

    // 入力補助ラベル
    el("weeklyHoursLabel").textContent = `${costs.weeklyHours}時間/週`;
    el("rateLimitHitsLabel").textContent = `週${diagnosis.rateLimitHits}回`;
    el("usageNormalizedLabel").textContent =
      `設計${diagnosis.usage.designPct}% / 日常${diagnosis.usage.dailyPct}% / 文章${diagnosis.usage.reviewPct}%`;

    // 特典控除の適用可否注記
    const noteEl = el("benefitEligibilityNote");
    const warnings = [];
    if (input.deductYoutubeFamily && !costs.plans.google.includesYoutubeFamily) {
      warnings.push("YouTube Premiumファミリー控除はGoogle AI Ultra 5x / 20x選択時のみ反映されます。");
    }
    if (input.deductCloudStorage && !costs.plans.google.includesLargeStorage) {
      warnings.push("大容量ストレージ控除はGoogle AI Pro以上選択時のみ反映されます。");
    }
    if (warnings.length > 0) {
      noteEl.textContent = warnings.join(" ");
      noteEl.hidden = false;
    } else {
      noteEl.hidden = true;
    }

    // 1. KPIカード
    el("kpiGrossMonthly").textContent = calc.formatUsd(costs.grossMonthlyUsd);
    el("kpiGrossSub").textContent =
      `年額${calc.formatUsd(costs.grossAnnualUsd)}` +
      calc.formatOptionalJpy(costs.grossMonthlyUsd, fx);

    el("kpiNetMonthly").textContent = calc.formatUsd(costs.netAiMonthlyUsd);
    el("kpiNetSub").textContent =
      `重複控除 -${calc.formatUsd(costs.benefitDeductionUsd)} / 年額${calc.formatUsd(costs.netAiAnnualUsd)}` +
      calc.formatOptionalJpy(costs.netAiMonthlyUsd, fx);

    el("kpiHourlyNet").textContent = `${calc.formatUsd(costs.hourlyNetUsd)}/h`;
    el("kpiHourlySub").textContent =
      `月約${costs.monthlyHours}時間稼働（定価基準${calc.formatUsd(costs.hourlyGrossUsd)}/h）`;

    el("kpiSavings").textContent = `${calc.formatUsd(diagnosis.monthlySavingsUsd)}/月`;
    el("kpiSavingsSub").textContent =
      `年額${calc.formatUsd(diagnosis.annualSavingsUsd)}（${diagnosis.savingsPct}%）` +
      calc.formatOptionalJpy(diagnosis.monthlySavingsUsd, fx);

    // 2. 適正化診断カード
    const diagCard = el("diagCard");
    diagCard.className = `panel diag-card severity-${diagnosis.severity}`;

    const diagBadge = el("diagBadge");
    diagBadge.className = `badge badge-${diagnosis.severity}`;
    diagBadge.textContent = diagnosis.badge;

    el("diagTitle").textContent = diagnosis.title;
    el("diagRecommendedPlan").textContent = diagnosis.recommendedPlanSummary;
    renderList(el("diagReasons"), diagnosis.reasons);
    renderList(el("diagActions"), diagnosis.actions);

    // 3. 構成比較バー
    renderCostBars(result);

    // 4. 損益分岐
    el("beTargetBadge").textContent =
      `対象${calc.formatUsd(breakeven.targetMonthlyUsd)}/月`;

    const diffSales = breakeven.productSalesNeeded - breakeven.productNaiveSalesNeeded;
    el("feeCallout").textContent =
      `回収対象：${breakeven.targetLabel}（${calc.formatUsd(breakeven.targetMonthlyUsd)}/月${calc.formatOptionalJpy(breakeven.targetMonthlyUsd, fx)}）。` +
      `低単価商品は定価${calc.formatUsd(breakeven.productPriceUsd)}から決済・販売手数料${breakeven.platformFeePct}%を引いた手取り${calc.formatUsd(breakeven.productNetUnitUsd)}/件で計算しています` +
      (diffSales > 0
        ? `（定価ベース計算より月+${diffSales}件多く必要になり、過小見積もりを防げます）。`
        : "。");

    el("beTimeValue").textContent = `${breakeven.timeSavedHoursNeeded}時間/月`;
    el("beTimeDetail").textContent =
      `週${breakeven.timeSavedWeeklyHoursNeeded}時間の時短で回収（時短単価${calc.formatUsd(breakeven.hourlyValueUsd)}/h換算・月間AI稼働の${breakeven.timeSavedRatioOfUsagePct}%相当）。`;

    el("beProductValue").textContent = `${breakeven.productSalesNeeded}件/月`;
    el("beProductDetail").textContent =
      `定価${calc.formatUsd(breakeven.productPriceUsd)} − 手数料${breakeven.platformFeePct}% ＝ 手取り${calc.formatUsd(breakeven.productNetUnitUsd)}/件（理論値${breakeven.productSalesExact}件）。`;

    el("beAspValue").textContent = `${breakeven.aspConversionsNeeded}件/月`;
    el("beAspDetail").textContent =
      `確定報酬${calc.formatUsd(breakeven.aspUnitUsd)}/件で算出（理論値${breakeven.aspConversionsExact}件）。`;

    // ミックス試算
    const clampedPct = Math.min(100, breakeven.mixCoveragePct);
    el("mixCoverageLabel").textContent = `${breakeven.mixCoveragePct}%`;
    el("mixCoverageBar").style.width = `${clampedPct}%`;

    const surplusText =
      breakeven.mixSurplusUsd >= 0
        ? `回収達成（+${calc.formatUsd(breakeven.mixSurplusUsd)}/月黒字）`
        : `あと${calc.formatUsd(Math.abs(breakeven.mixSurplusUsd))}/月で回収`;

    el("mixSummary").textContent =
      `合計見込み：${calc.formatUsd(breakeven.mixTotalRevenueUsd)}/月` +
      `（紹介${calc.formatUsd(breakeven.mixAspRevenueUsd)} ＋ 商品手取り${calc.formatUsd(breakeven.mixProductRevenueUsd)}）→ ${surplusText}`;

    // 5. プレビュー
    el("markdownPreview").textContent = result.shareTexts.markdown;
  }

  function applyPreset(presetId) {
    const preset = calc.PRESETS[presetId];
    if (!preset) return;

    el(ids.googlePlan).value = preset.googlePlan;
    el(ids.claudePlan).value = preset.claudePlan;
    el(ids.chatgptPlan).value = preset.chatgptPlan;
    el(ids.xPremium).checked = preset.xPremium;
    el(ids.customUsd).value = preset.customUsd;
    el(ids.weeklyHours).value = preset.weeklyHours;
    el(ids.rateLimitHits).value = preset.rateLimitHits;

    document.querySelectorAll(".preset-btn").forEach(function (btn) {
      btn.classList.toggle("is-active", btn.getAttribute("data-preset") === presetId);
    });

    updateUI();
  }

  function copyText(text, successMsg) {
    const statusEl = el("copyStatus");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(function () {
          statusEl.textContent = successMsg;
        })
        .catch(function () {
          fallbackCopy(text, successMsg);
        });
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      el("copyStatus").textContent = successMsg;
    } catch (_err) {
      el("copyStatus").textContent = "コピーに失敗しました。下のプレビューから手動コピーしてください。";
    }
    document.body.removeChild(ta);
  }

  // イベント登録
  Object.keys(ids).forEach(function (key) {
    const node = el(ids[key]);
    if (!node) return;
    const evt = node.type === "checkbox" || node.tagName === "SELECT" ? "change" : "input";
    node.addEventListener(evt, function () {
      document.querySelectorAll(".preset-btn").forEach(function (btn) {
        btn.classList.remove("is-active");
      });
      updateUI();
    });
  });

  document.querySelectorAll(".preset-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      applyPreset(btn.getAttribute("data-preset"));
    });
  });

  el("copyMarkdownBtn").addEventListener("click", function () {
    if (latestResult) {
      copyText(latestResult.shareTexts.markdown, "Markdownをコピーしました");
    }
  });

  el("copySnsBtn").addEventListener("click", function () {
    if (latestResult) {
      copyText(latestResult.shareTexts.sns, "SNS共有テキストをコピーしました");
    }
  });

  updateUI();
})();
