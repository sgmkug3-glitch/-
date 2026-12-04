const SVG_ICONS = {
  sprout: `<svg class="tip-icon" viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="16" fill="#DCFCE7"/><path d="M16 24V14" stroke="#14532D" stroke-width="2" stroke-linecap="round"/><path d="M16 15C16 10 21 8 24 10C24 13 20 16 16 15Z" fill="#4ADE80" stroke="#14532D" stroke-width="1.6"/><path d="M16 17C16 13 11 11 8 13C8 16 12 18 16 17Z" fill="#22A06B" stroke="#14532D" stroke-width="1.6"/></svg>`,
  tree: `<svg class="tip-icon" viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="16" fill="#ECFDF5"/><path d="M16 25V17" stroke="#92400E" stroke-width="2.5" stroke-linecap="round"/><circle cx="16" cy="13" r="7" fill="#22A06B" stroke="#14532D" stroke-width="1.6"/><circle cx="12" cy="15" r="4" fill="#4ADE80"/></svg>`,
  coin: `<svg class="tip-icon" viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="16" fill="#FEF3C7"/><circle cx="16" cy="16" r="8" fill="#FBBF24" stroke="#92400E" stroke-width="1.8"/><text x="16" y="20" text-anchor="middle" font-size="10" font-weight="800" fill="#78350F">₩</text></svg>`
};

const AUTOCOMPLETE_SUGGESTIONS = [
  "2050년 노년부양비는 몇 명이나 되나요?",
  "2072년 노년부양비와 청년 1명의 부담은 어떤가요?",
  "국민연금 기금은 언제 정점을 찍고 언제 소진되나요?",
  "기금이 소진되면 국민연금을 못 받게 되나요?",
  "생산연령인구(15~64세)는 얼마나 줄어드나요?",
  "고령인구(65세 이상) 비중은 2072년에 몇 %인가요?",
  "부양비 급증 시대에 개인 노후 준비는 어떻게 할까요?"
];

let demographicData = null;
let demoChart = null;
let currentChartMode = "dep";
let calcTimer = null;
let shockScenario = false;
let receiptTiming = "normal";
let lastCalcResult = null;

document.addEventListener("DOMContentLoaded", () => {
  initTabs();
  initSliders();
  initScenarioToggle();
  initTimingSelector();
  initChatbot();
  initTab3();
  const gotoBtn = document.getElementById("goto-tab2-btn");
  if (gotoBtn) {
    gotoBtn.addEventListener("click", () => {
      document.querySelector('.tab-btn[data-tab="tab2"]').click();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }
  runCalculation();
  loadDemographicData();
});

function initTabs() {
  const buttons = document.querySelectorAll(".tab-btn");
  const panels = document.querySelectorAll(".tab-panel");

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.tab;
      buttons.forEach((b) => {
        b.classList.toggle("active", b === btn);
        b.setAttribute("aria-selected", b === btn ? "true" : "false");
      });
      panels.forEach((p) => p.classList.toggle("active", p.id === target));

      if (target === "tab2" && demographicData) {
        renderChart(currentChartMode);
      }
    });
  });
}

function initSliders() {
  const mappings = [
    ["input-age", "val-age"],
    ["input-retire-age", "val-retire-age"],
    ["input-saving", "val-saving"],
    ["input-expense", "val-expense"],
    ["input-income", "val-income"]
  ];

  mappings.forEach(([inputId, labelId]) => {
    const input = document.getElementById(inputId);
    const label = document.getElementById(labelId);
    input.addEventListener("input", () => {
      if (inputId === "input-age") {
        const retireInput = document.getElementById("input-retire-age");
        if (Number(retireInput.value) <= Number(input.value)) {
          retireInput.value = Math.min(72, Number(input.value) + 1);
          document.getElementById("val-retire-age").textContent = retireInput.value;
        }
      }
      label.textContent = input.value;
      clearTimeout(calcTimer);
      calcTimer = setTimeout(runCalculation, 120);
    });
  });
}

function initScenarioToggle() {
  const buttons = document.querySelectorAll(".scenario-btn");
  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      shockScenario = btn.dataset.shock === "true";
      buttons.forEach((b) => b.classList.toggle("active", b === btn));
      runCalculation();
    });
  });
}

function initTimingSelector() {
  const buttons = document.querySelectorAll(".timing-btn");
  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      receiptTiming = btn.dataset.timing || "normal";
      buttons.forEach((b) => b.classList.toggle("active", b === btn));
      runCalculation();
    });
  });
}

async function runCalculation() {
  const payload = {
    age: Number(document.getElementById("input-age").value),
    retire_age: Number(document.getElementById("input-retire-age").value),
    monthly_saving: Number(document.getElementById("input-saving").value),
    desired_expense: Number(document.getElementById("input-expense").value),
    monthly_income: Number(document.getElementById("input-income").value),
    shock_scenario: shockScenario,
    receipt_timing: receiptTiming
  };

  try {
    const res = await fetch("/api/calculate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    updateTab1UI(data);
  } catch (err) {
    console.error("계산 API 오류:", err);
  }
}

function updateTab1UI(data) {
  lastCalcResult = data;
  const { timeline, kosis, pension, prescription, inputs } = data;
  const retireDep = kosis.retire.old_age_dependency;
  const nowDep = kosis.current.old_age_dependency;

  const gotoYearEl = document.getElementById("goto-retire-year");
  if (gotoYearEl) gotoYearEl.textContent = timeline.retire_year;
  const retirePill = document.getElementById("retire-marker-pill");
  if (retirePill) retirePill.textContent = `📍 내 은퇴: ${timeline.retire_year}년`;
  const ctxPill = document.getElementById("chat-context-pill");
  if (ctxPill) {
    const gapVal = Math.round(prescription.gap_monthly);
    const gapText = gapVal >= 0 ? `여유 +${gapVal}만` : `부족 ${Math.abs(gapVal)}만`;
    ctxPill.textContent =
      `🎯 맞춤 코칭 연동 중: ${inputs.age}세 · ${timeline.retire_year}년 은퇴 · 월 예상 ${Math.round(pension.total_monthly)}만원 (${gapText})`;
  }
  if (document.getElementById("tab2").classList.contains("active") && demographicData) {
    renderChart(currentChartMode);
  }

  document.getElementById("retire-year-label").textContent = timeline.retire_year;
  document.getElementById("retire-dep-num").textContent = retireDep.toFixed(1);
  document.getElementById("dep-now-val").textContent = `${nowDep.toFixed(1)}명`;
  document.getElementById("dep-retire-yr-tag").textContent = `${timeline.retire_year}년 은퇴 시`;
  document.getElementById("dep-retire-val").textContent = `${retireDep.toFixed(1)}명`;

  document.getElementById("floating-weight").textContent =
    `청년 ${prescription.workers_per_elder}명이 어르신 1명 부양!`;

  const stage = document.getElementById("animation-stage");
  stage.className = `animation-stage burden-${prescription.burden_level}`;

  const burdenBadge = document.getElementById("burden-badge");
  burdenBadge.textContent = prescription.burden_label;
  burdenBadge.className = "pill-badge";
  if (prescription.burden_level === "heavy") burdenBadge.classList.add("warn");
  if (prescription.burden_level === "extreme") burdenBadge.classList.add("danger");

  const rxBadge = document.getElementById("rx-status-badge");
  rxBadge.textContent = prescription.status_badge;
  rxBadge.className = "pill-badge";
  if (prescription.status_badge === "처방 필요") rxBadge.classList.add("warn");
  if (prescription.status_badge === "긴급 보완") rxBadge.classList.add("danger");

  document.getElementById("rx-achievement").textContent = `${prescription.achievement_rate}%`;
  document.getElementById("rx-summary").textContent = prescription.summary;

  const desired = inputs.desired_expense;
  const npsPct = Math.min(100, (pension.nps_monthly / desired) * 100);
  const personalPct = Math.min(100 - npsPct, (pension.personal_monthly / desired) * 100);

  document.getElementById("bar-nps").style.width = `${npsPct}%`;
  document.getElementById("bar-personal").style.width = `${personalPct}%`;

  document.getElementById("total-monthly-val").textContent = Math.round(pension.total_monthly).toLocaleString();
  document.getElementById("desired-monthly-val").textContent = Math.round(desired).toLocaleString();
  document.getElementById("nps-monthly-val").textContent = Math.round(pension.nps_monthly).toLocaleString();
  document.getElementById("personal-monthly-val").textContent = Math.round(pension.personal_monthly).toLocaleString();

  const scenarioBox = document.getElementById("scenario-toggle-box");
  const scenarioNote = document.getElementById("scenario-note");
  if (inputs.shock_scenario) {
    scenarioBox.classList.add("is-shock");
    const baseVal = Math.round(pension.nps_baseline_monthly);
    const shockVal = Math.round(pension.nps_shock_monthly);
    const diffVal = Math.abs(Math.round(pension.shock_diff));
    const extraSave = Math.round(pension.extra_saving_for_shock);
    scenarioNote.innerHTML =
      `⚠️ 수급연령 68세 연장·소득대체율 하향 시: <strong>월 ${baseVal}만원 → ${shockVal}만원</strong> (${diffVal}만원 감소) · 메우려면 개인 적립 <strong>월 +${extraSave}만원</strong> 추가 필요`;
  } else {
    scenarioBox.classList.remove("is-shock");
    scenarioNote.innerHTML =
      `현행 제도 유지 시 예상 국민연금: <strong>월 ${Math.round(pension.nps_baseline_monthly)}만원</strong> (개혁 시 월 ${Math.round(pension.nps_shock_monthly)}만원으로 감소 예상)`;
  }

  const timingNote = document.getElementById("timing-note");
  const activeNps = Math.round(pension.nps_monthly);
  const normalNps = Math.round(pension.nps_normal_active);
  const tDiff = Math.round(pension.timing_diff);
  if (inputs.receipt_timing === "early") {
    timingNote.innerHTML =
      `⏳ <strong>60세 조기수령(-30%)</strong> 선택: 정상(${normalNps}만원) 대비 <strong>월 ${tDiff}만원</strong> 줄어든 <strong>${activeNps}만원</strong>을 받습니다.`;
  } else if (inputs.receipt_timing === "deferred") {
    timingNote.innerHTML =
      `🚀 <strong>70세 연기수령(+36%)</strong> 선택: 정상(${normalNps}만원) 대비 <strong>월 +${tDiff}만원</strong> 늘어난 <strong>${activeNps}만원</strong>을 평생 받습니다!`;
  } else {
    timingNote.innerHTML =
      `✅ <strong>정상수령</strong> 기준 월 <strong>${activeNps}만원</strong>입니다. 1년 늦출 때마다 연 7.2%씩 평생 증액됩니다.`;
  }

  const gapTag = document.getElementById("gap-tag");
  if (prescription.gap_monthly >= 0) {
    gapTag.textContent = `여유 +${Math.round(prescription.gap_monthly).toLocaleString()}만원`;
    gapTag.classList.add("surplus");
  } else {
    gapTag.textContent = `부족 ${Math.abs(Math.round(prescription.gap_monthly)).toLocaleString()}만원`;
    gapTag.classList.remove("surplus");
  }

  const tipsGrid = document.getElementById("tips-grid");
  tipsGrid.innerHTML = prescription.tips
    .map(
      (t) => `
      <div class="tip-card">
        ${SVG_ICONS[t.icon] || SVG_ICONS.sprout}
        <h3>${t.title}</h3>
        <p>${t.desc}</p>
      </div>`
    )
    .join("");
}

async function loadDemographicData() {
  try {
    const res = await fetch("/api/demographic-data");
    demographicData = await res.json();

    document.getElementById("corr-val").textContent =
      demographicData.correlations.old_age_dep_vs_nps_balance;

    const h = demographicData.highlights;
    document.getElementById("hl-dep-2026").textContent = `${h.dep_2026}명`;
    document.getElementById("hl-dep-2050").textContent = `${h.dep_2050}명`;
    document.getElementById("hl-dep-2072").textContent = `${h.dep_2072}명`;
    document.getElementById("hl-work-diff").textContent =
      `${h.working_2026_m.toLocaleString()}만 → ${h.working_2072_m.toLocaleString()}만`;

    document.querySelectorAll(".mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".mode-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        currentChartMode = btn.dataset.mode;
        renderChart(currentChartMode);
      });
    });

    renderChart(currentChartMode);
  } catch (err) {
    console.error("인구 데이터 로드 오류:", err);
  }
}

function renderChart(mode) {
  if (!demographicData) return;
  const ctx = document.getElementById("demographicChart").getContext("2d");
  if (demoChart) demoChart.destroy();

  const years = demographicData.years;
  const s = demographicData.series;

  const datasets =
    mode === "dep"
      ? [
          {
            label: "노년부양비 (명/100명당)",
            data: s.old_age_dependency,
            borderColor: "#FF7A59",
            backgroundColor: "rgba(255, 122, 89, 0.12)",
            borderWidth: 3,
            tension: 0.35,
            yAxisID: "yLeft",
            pointRadius: 0,
            pointHoverRadius: 5
          },
          {
            label: "국민연금 기금 적립금 (조원)",
            data: s.nps_fund_trillion,
            borderColor: "#22A06B",
            backgroundColor: "rgba(74, 222, 128, 0.22)",
            fill: true,
            borderWidth: 2.5,
            tension: 0.35,
            yAxisID: "yRight",
            pointRadius: 0,
            pointHoverRadius: 5
          }
        ]
      : [
          {
            label: "생산연령인구 15~64세 (만명)",
            data: s.pop_15_64.map((v) => Math.round(v / 10000)),
            borderColor: "#22A06B",
            borderWidth: 3,
            tension: 0.35,
            yAxisID: "yLeft",
            pointRadius: 0
          },
          {
            label: "고령인구 65세+ (만명)",
            data: s.pop_65_plus.map((v) => Math.round(v / 10000)),
            borderColor: "#F59E0B",
            borderWidth: 3,
            tension: 0.35,
            yAxisID: "yLeft",
            pointRadius: 0
          },
          {
            label: "국민연금 기금 적립금 (조원)",
            data: s.nps_fund_trillion,
            borderColor: "#14532D",
            backgroundColor: "rgba(34, 160, 107, 0.14)",
            fill: true,
            borderDash: [5, 4],
            borderWidth: 2,
            tension: 0.35,
            yAxisID: "yRight",
            pointRadius: 0
          }
        ];

  const retireLinePlugin = {
    id: "retireLine",
    afterDatasetsDraw(chart) {
      if (!lastCalcResult) return;
      const retireYear = lastCalcResult.timeline.retire_year;
      const idx = years.indexOf(retireYear);
      if (idx === -1) return;
      const xPos = chart.scales.x.getPixelForValue(idx);
      const { top, bottom } = chart.chartArea;
      const c = chart.ctx;
      c.save();
      c.beginPath();
      c.setLineDash([6, 5]);
      c.lineWidth = 2.5;
      c.strokeStyle = "#0284C7";
      c.moveTo(xPos, top);
      c.lineTo(xPos, bottom);
      c.stroke();
      c.setLineDash([]);

      const label = `내 은퇴 ${retireYear}년`;
      c.font = "700 11px Pretendard, sans-serif";
      const textW = c.measureText(label).width;
      const boxW = textW + 14;
      const boxH = 22;
      const boxX = Math.min(Math.max(xPos - boxW / 2, chart.chartArea.left), chart.chartArea.right - boxW);
      const boxY = top + 6;
      c.fillStyle = "#0284C7";
      c.beginPath();
      c.roundRect(boxX, boxY, boxW, boxH, 8);
      c.fill();
      c.fillStyle = "#FFFFFF";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(label, boxX + boxW / 2, boxY + boxH / 2);
      c.restore();
    }
  };

  demoChart = new Chart(ctx, {
    type: "line",
    data: { labels: years, datasets },
    plugins: [retireLinePlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: {
          position: "top",
          labels: { usePointStyle: true, font: { family: "Pretendard", weight: "600" } }
        }
      },
      scales: {
        x: { grid: { display: false }, ticks: { maxTicksLimit: 10 } },
        yLeft: {
          type: "linear",
          position: "left",
          title: { display: true, text: mode === "dep" ? "노년부양비 (명)" : "인구 수 (만명)" },
          grid: { color: "rgba(34, 160, 107, 0.08)" }
        },
        yRight: {
          type: "linear",
          position: "right",
          title: { display: true, text: "기금 적립금 (조원)" },
          grid: { drawOnChartArea: false }
        }
      }
    }
  });
}

function initChatbot() {
  const form = document.getElementById("chat-form");
  const input = document.getElementById("chat-input");
  const acList = document.getElementById("autocomplete-list");

  document.querySelectorAll(".chip-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      sendChatQuestion(btn.dataset.q);
    });
  });

  input.addEventListener("input", () => {
    const val = input.value.trim();
    if (!val) {
      acList.hidden = true;
      return;
    }
    const matches = AUTOCOMPLETE_SUGGESTIONS.filter((s) =>
      s.toLowerCase().includes(val.toLowerCase())
    ).slice(0, 4);

    if (matches.length === 0) {
      acList.hidden = true;
      return;
    }

    acList.innerHTML = matches
      .map((m) => `<div class="autocomplete-item">${m}</div>`)
      .join("");
    acList.hidden = false;

    acList.querySelectorAll(".autocomplete-item").forEach((item) => {
      item.addEventListener("click", () => {
        input.value = item.textContent;
        acList.hidden = true;
        sendChatQuestion(item.textContent);
      });
    });
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".chat-input-area")) {
      acList.hidden = true;
    }
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    acList.hidden = true;
    input.value = "";
    sendChatQuestion(q);
  });
}

const chatHistory = [];

function formatChatHtml(text) {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return escaped
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/`(.*?)`/g, "<code>$1</code>");
}

function appendMessage(role, text) {
  const box = document.getElementById("chat-messages");
  const wrapper = document.createElement("div");
  wrapper.className = `msg ${role}`;
  wrapper.innerHTML = `<div class="msg-bubble">${formatChatHtml(text)}</div>`;
  box.appendChild(wrapper);
  box.scrollTop = box.scrollHeight;
  return wrapper;
}

async function sendChatQuestion(question) {
  appendMessage("user", question);
  const loadingEl = appendMessage("bot", "답변을 준비하고 있어요... 🌱");

  const userContext = lastCalcResult
    ? {
        age: lastCalcResult.inputs.age,
        retire_age: lastCalcResult.inputs.retire_age,
        retire_year: lastCalcResult.timeline.retire_year,
        monthly_income: lastCalcResult.inputs.monthly_income,
        monthly_saving: lastCalcResult.inputs.monthly_saving,
        desired_expense: lastCalcResult.inputs.desired_expense,
        shock_scenario: lastCalcResult.inputs.shock_scenario,
        receipt_timing: lastCalcResult.inputs.receipt_timing,
        nps_monthly: lastCalcResult.pension.nps_monthly,
        personal_monthly: lastCalcResult.pension.personal_monthly,
        total_monthly: lastCalcResult.pension.total_monthly,
        gap_monthly: lastCalcResult.prescription.gap_monthly,
        retire_dep: lastCalcResult.kosis.retire.old_age_dependency
      }
    : null;

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question,
        history: chatHistory.slice(-6),
        user_context: userContext
      })
    });
    const data = await res.json();
    loadingEl.remove();
    const answer = data.answer || "답변을 가져오지 못했어요.";
    appendMessage("bot", answer);
    if (data.answer) {
      chatHistory.push({ role: "user", content: question });
      chatHistory.push({ role: "assistant", content: answer });
    }
  } catch (err) {
    loadingEl.remove();
    appendMessage("bot", "일시적인 통신 오류가 발생했어요. 다시 시도해 주세요!");
  }
}

const FACT_CHECK_QUIZZES = [
  {
    q: "Q1. 2055년에 국민연금 기금이 소진되면, 내가 낸 돈과 연금은 0원이 된다?",
    answer: "X",
    explain:
      "틀렸습니다! 기금이 소진되면 적립금 대신 그해 걷은 보험료와 국고 지원으로 지급하는 '부과방식'으로 전환되어 연금 지급 자체는 유지됩니다."
  },
  {
    q: "Q2. 국민연금 대신 그 돈으로 주식(S&P500)만 투자하는 것이 모든 면에서 유리하다?",
    answer: "X",
    explain:
      "틀렸습니다! 국민연금은 매년 물가상승률을 반영해 수령액이 오르고, 사망 시까지 평생(종신) 지급되며 장애·유족연금까지 보장하는 장수 리스크 방어 수단입니다."
  },
  {
    q: "Q3. 한국의 고령화 속도는 일본·독일 등 OECD 주요국과 비슷한 수준이라 천천히 개혁해도 된다?",
    answer: "X",
    explain:
      "틀렸습니다! 한국은 합계출산율 저하로 세계에서 가장 빠르게 초고령사회로 진입하고 있어(2072년 노년부양비 104.2명), 세대 간 부담을 나누는 연금개혁이 시급합니다."
  }
];

const POLICY_CARDS = [
  {
    id: "A",
    tag: "카드 A · 보험료율",
    title: "보험료율 인상 (9% → 13%)",
    desc: "매달 내는 보험료 비율을 단계적으로 높여 기금 수입을 늘립니다.",
    years: 12,
    youth: -25,
    senior: 5,
    posLabel: "기금 +12년",
    negLabel: "2030 지지율 -25%"
  },
  {
    id: "B",
    tag: "카드 B · 수급연령",
    title: "수급 개시 연령 연장 (65세 → 68세)",
    desc: "연금을 받기 시작하는 나이를 늦춰 지출 속도를 줄입니다.",
    years: 10,
    youth: 10,
    senior: -25,
    posLabel: "기금 +10년",
    negLabel: "5060 지지율 -25%"
  },
  {
    id: "C",
    tag: "카드 C · 기금운용",
    title: "해외·대체투자 공격적 확대",
    desc: "기금 목표수익률을 높여 보험료·연령 부담을 완화합니다.",
    years: 7,
    youth: 5,
    senior: 5,
    posLabel: "기금 +7년",
    negLabel: "금융위기 변동성 주의"
  },
  {
    id: "D",
    tag: "카드 D · 국가재정",
    title: "국고(세금) 투입 + 출산 크레딧 강화",
    desc: "정부 재정을 직접 보태 세대 갈등을 줄이고 출산을 장려합니다.",
    years: 8,
    youth: 10,
    senior: 10,
    posLabel: "기금 +8년 · 지지율 +10%",
    negLabel: "국가 재정·세수 부담"
  }
];

function initTab3() {
  const quizList = document.getElementById("quiz-list");
  const scorePill = document.getElementById("fc-score-pill");
  if (!quizList) return;

  const quizState = { answered: 0, correct: 0 };

  quizList.innerHTML = FACT_CHECK_QUIZZES.map(
    (item, idx) => `
      <div class="quiz-item" data-idx="${idx}">
        <div class="quiz-q">${item.q}</div>
        <div class="ox-row">
          <button type="button" class="ox-btn" data-choice="O">⭕ 그렇다 (O)</button>
          <button type="button" class="ox-btn" data-choice="X">❌ 아니다 (X)</button>
        </div>
        <div class="quiz-explain" hidden></div>
      </div>
    `
  ).join("");

  quizList.querySelectorAll(".ox-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const card = btn.closest(".quiz-item");
      if (card.dataset.done === "true") return;
      card.dataset.done = "true";

      const idx = Number(card.dataset.idx);
      const quiz = FACT_CHECK_QUIZZES[idx];
      const choice = btn.dataset.choice;
      const isCorrect = choice === quiz.answer;

      quizState.answered += 1;
      if (isCorrect) quizState.correct += 1;

      card.classList.add(isCorrect ? "answered-right" : "answered-wrong");
      btn.classList.add(isCorrect ? "picked-correct" : "picked-wrong");
      card.querySelectorAll(".ox-btn").forEach((b) => (b.disabled = true));

      const expEl = card.querySelector(".quiz-explain");
      expEl.hidden = false;
      expEl.innerHTML = `<strong>${isCorrect ? "✅ 정답입니다!" : `❌ 오답 (정답: ${quiz.answer})`}</strong> ${quiz.explain}`;
      scorePill.textContent = `정답 ${quizState.correct} / ${FACT_CHECK_QUIZZES.length}`;
    });
  });

  const grid = document.getElementById("policy-cards-grid");
  const selectedIds = new Set();

  function renderHearingState() {
    let depleteYear = 2055;
    let youth = 70;
    let senior = 70;

    POLICY_CARDS.forEach((p) => {
      if (selectedIds.has(p.id)) {
        depleteYear += p.years;
        youth += p.youth;
        senior += p.senior;
      }
    });

    youth = Math.max(10, Math.min(100, youth));
    senior = Math.max(10, Math.min(100, senior));
    const addedYears = depleteYear - 2055;

    document.getElementById("h-deplete-year").textContent = `${depleteYear}년`;
    document.getElementById("h-deplete-delta").textContent =
      addedYears > 0 ? `+${addedYears}년 연장됨! (기준 2055년)` : "기준 시점 (목표 2070년+)";
    document.getElementById("h-youth-val").textContent = `${youth}%`;
    document.getElementById("h-senior-val").textContent = `${senior}%`;

    const yBar = document.getElementById("h-youth-bar");
    const sBar = document.getElementById("h-senior-bar");
    yBar.style.width = `${youth}%`;
    sBar.style.width = `${senior}%`;
    yBar.classList.toggle("low", youth < 50);
    sBar.classList.toggle("low", senior < 50);

    const verdictEl = document.getElementById("hearing-verdict-text");
    if (selectedIds.size === 0) {
      verdictEl.textContent = "개혁 카드를 1~2개 선택하면 기금 연장 효과와 세대별 여론 반응이 즉시 나타납니다.";
    } else if (depleteYear >= 2072 && youth >= 55 && senior >= 55) {
      verdictEl.innerHTML =
        `🏆 <strong>균형 개혁가 판정!</strong> 기금 소진을 <strong>${depleteYear}년</strong>까지 늦추면서도 2030·5060 세대 갈등을 안정적으로 관리했습니다.`;
    } else if (youth < 50 || senior < 50) {
      const angry = youth < 50 ? "2030 청년층" : "5060 중장년층";
      verdictEl.innerHTML =
        `🔥 <strong>세대 갈등 경고!</strong> 기금은 <strong>${depleteYear}년</strong>까지 연장됐지만 <strong>${angry}의 강한 반발</strong>이 예상됩니다. 다른 카드와 조합해 균형을 맞춰보세요!`;
    } else {
      verdictEl.innerHTML =
        `⚖️ 현재 기금 소진 시점은 <strong>${depleteYear}년(+${addedYears}년)</strong>입니다. 카드를 1개 더 조합해 장기 지속가능성을 높여보세요!`;
    }

    grid.querySelectorAll(".policy-card").forEach((el) => {
      el.classList.toggle("selected", selectedIds.has(el.dataset.id));
    });
  }

  grid.innerHTML = POLICY_CARDS.map(
    (p) => `
      <button type="button" class="policy-card" data-id="${p.id}">
        <span class="policy-card-tag">${p.tag}</span>
        <h3>${p.title}</h3>
        <p>${p.desc}</p>
        <div class="policy-effects">
          <span class="eff-pos">${p.posLabel}</span>
          <span class="eff-neg">${p.negLabel}</span>
        </div>
      </button>
    `
  ).join("");

  grid.querySelectorAll(".policy-card").forEach((el) => {
    el.addEventListener("click", () => {
      const id = el.dataset.id;
      if (selectedIds.has(id)) {
        selectedIds.delete(id);
      } else {
        if (selectedIds.size >= 2) {
          const first = selectedIds.values().next().value;
          selectedIds.delete(first);
        }
        selectedIds.add(id);
      }
      renderHearingState();
    });
  });

  const resetBtn = document.getElementById("reset-hearing-btn");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      selectedIds.clear();
      renderHearingState();
    });
  }

  renderHearingState();
}
