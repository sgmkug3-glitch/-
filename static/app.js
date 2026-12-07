/* ==========================================================================
 * 내 노후 연금 시뮬레이터 (Pension Life Simulator) - Frontend Controller
 * 모든 계산은 Python 백엔드 API가 수행하며, JS는 API 결과를 표시하고 차트/UI를 갱신한다.
 * ========================================================================== */

if (typeof Chart !== "undefined" && Chart.defaults) {
  Chart.defaults.font.family = '"Pretendard", -apple-system, "Malgun Gothic", sans-serif';
  Chart.defaults.font.size = 12;
  Chart.defaults.font.weight = "500";
  Chart.defaults.color = "#6B7684";
}

const state = {
  birthYear: 2005,
  scenario: "중위",
  selectedYear: 2026,
  paygoSalary: 3193511,
  prevPaygo: null,
  prevElderlyCount: 0,
  populationData: null,
  pensionData: null,
  lifeData: null,
  returnsData: null,
  planData: null,
  crisisEnabled: false,
  baseCautions: {},
  dynamicCautions: {},
  activeInfoBtn: null,
  popChart: null,
  planChart: null,
  chatHistory: { population: [], plan: [] },
};

const ASSET_KEYS = ["deposit", "bond", "stock"];
const EXPENSE_ICONS = {
  food: "🍚",
  housing_living: "🏠",
  medical: "🏥",
  transport_comm: "🚌",
  leisure_culture: "🎨",
  clothing_etc: "👕",
};

function fmtWon(num) {
  if (num === null || num === undefined || Number.isNaN(Number(num))) return "-";
  return `${Math.round(Number(num)).toLocaleString("ko-KR")}원`;
}

function fmtManWon(num) {
  if (num === null || num === undefined || Number.isNaN(Number(num))) return "-";
  const man = Math.round(Number(num) / 10000);
  return `월 ${man.toLocaleString("ko-KR")}만 원`;
}

function fmtEokMan(num) {
  if (num === null || num === undefined || Number.isNaN(Number(num))) return "-";
  const abs = Math.abs(Math.round(Number(num)));
  if (abs < 10000) return `${abs.toLocaleString("ko-KR")}원`;
  const manTotal = Math.round(abs / 10000);
  const eok = Math.floor(manTotal / 10000);
  const man = manTotal % 10000;
  if (eok > 0 && man > 0) return `${eok.toLocaleString("ko-KR")}억 ${man.toLocaleString("ko-KR")}만 원`;
  if (eok > 0) return `${eok.toLocaleString("ko-KR")}억 원`;
  return `${man.toLocaleString("ko-KR")}만 원`;
}

function parseMoney(val) {
  const digits = String(val ?? "").replace(/[^\d]/g, "");
  return digits ? Number(digits) : 0;
}

function bindMoneyInputs() {
  document.querySelectorAll(".money-input").forEach((input) => {
    input.addEventListener("input", (e) => {
      const num = parseMoney(e.target.value);
      e.target.value = e.target.value.replace(/[^\d]/g, "") === "" ? "" : num.toLocaleString("ko-KR");
    });
  });
}

/* ==========================================================================
 * 'i' 주의사항 팝업 (7가지 규칙 준수)
 * ========================================================================== */
function setDynamicCautions(key, list) {
  state.dynamicCautions[key] = Array.isArray(list) ? list : [];
  const hasDynamic = state.dynamicCautions[key].length > 0;
  document.querySelectorAll(`.info-btn[data-caution-key="${key}"] .info-dot`).forEach((dot) => {
    dot.hidden = !hasDynamic;
  });
}

function positionPopover(btn, popover) {
  const rect = btn.getBoundingClientRect();
  const popRect = popover.getBoundingClientRect();
  const margin = 12;

  let left = rect.right + 8;
  let top = rect.top - 6;

  // 오른쪽 화면 밖으로 나가면 버튼 왼쪽 또는 화면 안쪽으로 조정
  if (left + popRect.width > window.innerWidth - margin) {
    left = Math.max(margin, rect.left - popRect.width - 8);
  }
  if (left + popRect.width > window.innerWidth - margin) {
    left = Math.max(margin, window.innerWidth - popRect.width - margin);
  }
  // 아래쪽 화면 밖으로 나가면 위로 조정
  if (top + popRect.height > window.innerHeight - margin) {
    top = Math.max(margin, window.innerHeight - popRect.height - margin);
  }
  if (top < margin) top = margin;

  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
}

function closeInfoPopover() {
  const popover = document.getElementById("info-popover");
  if (!popover || popover.hidden) return;
  const prevKey = state.activeInfoBtn ? state.activeInfoBtn.dataset.cautionKey : "";
  popover.hidden = true;
  if (state.activeInfoBtn) {
    state.activeInfoBtn.setAttribute("aria-expanded", "false");
    state.activeInfoBtn = null;
  }
  console.log(`[INFO] 팝업 닫기(${prevKey})`);
}

function openInfoPopover(btn) {
  const popover = document.getElementById("info-popover");
  const listEl = document.getElementById("info-popover-list");
  const key = btn.dataset.cautionKey;

  // 같은 'i' 다시 클릭 시 닫힘
  if (state.activeInfoBtn === btn && !popover.hidden) {
    closeInfoPopover();
    return;
  }

  // 다른 'i'가 열려 있으면 먼저 닫기 (한 번에 하나만)
  if (state.activeInfoBtn && state.activeInfoBtn !== btn) {
    closeInfoPopover();
  }

  const baseList = state.baseCautions[key] || [];
  const dynList = state.dynamicCautions[key] || [];
  listEl.innerHTML = "";

  baseList.forEach((msg) => {
    const li = document.createElement("li");
    li.textContent = msg;
    listEl.appendChild(li);
  });
  dynList.forEach((msg) => {
    const li = document.createElement("li");
    li.className = "dynamic-caution";
    li.textContent = `[계산 안내] ${msg}`;
    listEl.appendChild(li);
  });

  if (baseList.length === 0 && dynList.length === 0) {
    const li = document.createElement("li");
    li.textContent = "등록된 주의사항이 없습니다.";
    listEl.appendChild(li);
  }

  popover.hidden = false;
  btn.setAttribute("aria-expanded", "true");
  state.activeInfoBtn = btn;
  positionPopover(btn, popover);
  console.log(`[INFO] 팝업 열기(${key})`);
}

function initInfoPopovers() {
  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".info-btn");
    if (btn) {
      e.preventDefault();
      e.stopPropagation();
      openInfoPopover(btn);
      return;
    }
    const popover = document.getElementById("info-popover");
    if (popover && !popover.hidden && !popover.contains(e.target)) {
      closeInfoPopover();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeInfoPopover();
    }
  });

  window.addEventListener("resize", () => {
    const popover = document.getElementById("info-popover");
    if (state.activeInfoBtn && popover && !popover.hidden) {
      positionPopover(state.activeInfoBtn, popover);
    }
  });
}

/* ==========================================================================
 * 탭 전환
 * ========================================================================== */
function switchTab(tabId) {
  closeInfoPopover();
  document.querySelectorAll(".tab-btn").forEach((b) => {
    const active = b.dataset.tab === tabId;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.hidden = panel.id !== tabId;
  });
  console.log(`[TAB] 탭 전환 -> ${tabId}`);
}

/* ==========================================================================
 * SVG 캐릭터 (청년 10명 & 노인 캐릭터)
 * ========================================================================== */
function createYouthSvg(stressed) {
  const brow = stressed
    ? `<path d="M16 18 L22 21 M34 18 L28 21" stroke="#1f2937" stroke-width="1.8" stroke-linecap="round"/>`
    : `<circle cx="19" cy="20" r="1.5" fill="#1f2937"/><circle cx="31" cy="20" r="1.5" fill="#1f2937"/>`;
  const mouth = stressed
    ? `<path d="M21 28 Q25 24 29 28" fill="none" stroke="#1f2937" stroke-width="1.8" stroke-linecap="round"/>`
    : `<path d="M21 26 Q25 30 29 26" fill="none" stroke="#1f2937" stroke-width="1.8" stroke-linecap="round"/>`;
  const sweat = stressed
    ? `<path d="M40 12 C42 15 42 18 40 19 C38 18 38 15 40 12 Z" fill="#38bdf8"/>`
    : "";

  return `
    <svg class="youth-char" viewBox="0 0 50 60" aria-hidden="true">
      <!-- 두 팔을 위로 들어 판을 받침 -->
      <path d="M14 34 L8 10" stroke="#fdba74" stroke-width="5" stroke-linecap="round"/>
      <path d="M36 34 L42 10" stroke="#fdba74" stroke-width="5" stroke-linecap="round"/>
      <!-- 몸통 -->
      <rect x="15" y="31" width="20" height="22" rx="7" fill="#3b82f6"/>
      <!-- 머리 -->
      <circle cx="25" cy="22" r="11" fill="#fed7aa"/>
      <path d="M14 20 Q25 8 36 20" fill="#1e293b"/>
      ${brow}
      ${mouth}
      ${sweat}
    </svg>
  `;
}

function createElderlySvg(animatePop) {
  return `
    <svg class="elderly-char ${animatePop ? "pop-in" : ""}" viewBox="0 0 50 56" aria-hidden="true">
      <!-- 몸통 -->
      <rect x="14" y="31" width="22" height="20" rx="8" fill="#f97316"/>
      <!-- 흰머리 & 얼굴 -->
      <circle cx="25" cy="11" r="6" fill="#e5e7eb"/>
      <circle cx="25" cy="22" r="11" fill="#fde68a"/>
      <path d="M14 19 Q25 9 36 19" fill="#f3f4f6"/>
      <!-- 동그란 안경 -->
      <circle cx="20" cy="22" r="3.6" fill="none" stroke="#475569" stroke-width="1.5"/>
      <circle cx="30" cy="22" r="3.6" fill="none" stroke="#475569" stroke-width="1.5"/>
      <line x1="23.6" y1="22" x2="26.4" y2="22" stroke="#475569" stroke-width="1.4"/>
      <circle cx="20" cy="22" r="1" fill="#1f2937"/>
      <circle cx="30" cy="22" r="1" fill="#1f2937"/>
      <path d="M22 28 Q25 30 28 28" fill="none" stroke="#92400e" stroke-width="1.4" stroke-linecap="round"/>
    </svg>
  `;
}

function renderShoulderStage(yearItem) {
  const ratio = yearItem.old_age_dependency_ratio;
  const per10 = ratio / 10;

  document.getElementById("shoulder-year-badge").textContent = `${yearItem.year}년 (${yearItem.data_type})`;
  document.getElementById("stat-elderly-count").textContent = `${per10.toFixed(1)}명`;
  const highBurdenBadge = document.getElementById("high-burden-badge");
  if (highBurdenBadge) {
    highBurdenBadge.hidden = per10 < 5;
  }

  const floatingWeight = document.getElementById("floating-weight");
  if (floatingWeight) {
    floatingWeight.textContent = `청년 10명이 어르신 ${per10.toFixed(1)}명 부양!`;
  }
  const elderTeamLabel = document.getElementById("elder-team-label");
  if (elderTeamLabel) {
    elderTeamLabel.textContent = `어르신 ${per10.toFixed(1)}명`;
  }

  const stage = document.getElementById("shoulder-stage");
  let burdenClass = "burden-light";
  if (per10 >= 8.5) burdenClass = "burden-extreme";
  else if (per10 >= 5.5) burdenClass = "burden-heavy";
  else if (per10 >= 3.5) burdenClass = "burden-moderate";

  stage.className = `shoulder-stage ${burdenClass}`;
}

/* ==========================================================================
 * 탭 1: 인구구조 조회 & 차트
 * ========================================================================== */
const verticalLinePlugin = {
  id: "verticalHighlightLine",
  afterDatasetsDraw(chart, _args, pluginOptions) {
    const targetLabel = pluginOptions && pluginOptions.targetYear;
    if (!targetLabel) return;
    const xScale = chart.scales.x;
    const yScale = chart.scales.y;
    const idx = chart.data.labels.indexOf(String(targetLabel));
    if (idx === -1) return;

    const x = xScale.getPixelForValue(idx);
    const ctx = chart.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = "#f97316";
    ctx.lineWidth = 2;
    ctx.moveTo(x, yScale.top);
    ctx.lineTo(x, yScale.bottom);
    ctx.stroke();

    ctx.fillStyle = "#ea580c";
    ctx.font = "bold 12px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`내 65세 (${targetLabel})`, x, yScale.top + 14);
    ctx.restore();
  },
};

const depletionDividerPlugin = {
  id: "depletionDivider",
  afterDatasetsDraw(chart, _args, opts) {
    if (!opts) return;
    const { ctx, chartArea, scales } = chart;

    let depLeft = Infinity;
    let depRight = -Infinity;

    if (opts.afterIndex) {
      const idxLeft = opts.afterIndex - 1;
      const idxRight = opts.afterIndex;
      const x1 = scales.x.getPixelForValue(idxLeft);
      const x2 = scales.x.getPixelForValue(idxRight);
      const depX = (x1 + x2) / 2;

      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = "#dc2626";
      ctx.lineWidth = 2;
      ctx.moveTo(depX, chartArea.top);
      ctx.lineTo(depX, chartArea.bottom);
      ctx.stroke();

      const depText = `${opts.depletionYear}년 기금 소진 예상 (기금수익률 ${opts.fundReturnPct}% 가정)`;
      ctx.fillStyle = "#b91c1c";
      ctx.font = "bold 11px sans-serif";
      const depAlign = depX > chartArea.right - 130 ? "right" : "center";
      ctx.textAlign = depAlign;
      const depW = ctx.measureText(depText).width;
      depLeft = depAlign === "right" ? depX - depW : depX - depW / 2;
      depRight = depAlign === "right" ? depX : depX + depW / 2;
      ctx.fillText(depText, depX, chartArea.top + 14);
      ctx.restore();
    }

    const years = Array.isArray(opts.years) ? opts.years : [];
    const targetYear = Number(opts.my65Year);
    if (years.length > 0 && Number.isFinite(targetYear)) {
      const minY = years[0];
      const maxY = years[years.length - 1];
      let myX = null;
      let outOfRange = false;

      if (targetYear < minY) {
        myX = chartArea.left;
        outOfRange = true;
      } else if (targetYear > maxY) {
        myX = chartArea.right;
        outOfRange = true;
      } else {
        const exactIdx = years.indexOf(targetYear);
        if (exactIdx !== -1) {
          myX = scales.x.getPixelForValue(exactIdx);
        } else {
          for (let i = 0; i < years.length - 1; i += 1) {
            if (years[i] < targetYear && targetYear < years[i + 1]) {
              const ratio = (targetYear - years[i]) / (years[i + 1] - years[i]);
              const xA = scales.x.getPixelForValue(i);
              const xB = scales.x.getPixelForValue(i + 1);
              myX = xA + ratio * (xB - xA);
              break;
            }
          }
        }
      }

      if (myX !== null) {
        const myLabel = outOfRange
          ? `내 65세(${targetYear}년) (그래프 범위 밖)`
          : `내 65세(${targetYear}년)`;

        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = "#191F28";
        ctx.lineWidth = 2;
        ctx.moveTo(myX, chartArea.top);
        ctx.lineTo(myX, chartArea.bottom);
        ctx.stroke();

        ctx.fillStyle = "#191F28";
        ctx.font = "bold 12px sans-serif";
        const myW = ctx.measureText(myLabel).width;
        let myAlign = "center";
        if (myX - myW / 2 < chartArea.left + 4) {
          myAlign = "left";
        } else if (myX + myW / 2 > chartArea.right - 4) {
          myAlign = "right";
        }
        ctx.textAlign = myAlign;

        const myLeft =
          myAlign === "left" ? myX : myAlign === "right" ? myX - myW : myX - myW / 2;
        const myRight =
          myAlign === "left" ? myX + myW : myAlign === "right" ? myX : myX + myW / 2;
        const overlapped = myLeft <= depRight + 8 && myRight >= depLeft - 8;
        const myY = overlapped ? chartArea.top + 30 : chartArea.top + 14;
        const textX = myAlign === "left" ? myX + 4 : myAlign === "right" ? myX - 4 : myX;

        ctx.fillText(myLabel, textX, myY);
        ctx.restore();

        chart.$my65LineInfo = {
          targetYear,
          x: myX,
          outOfRange,
          label: myLabel,
          overlapped,
          y: myY,
        };
      }
    }
  },
};

let paygoAnimId = null;

function formatPaygoCompareHtml(val2070, valPeak, depletionYear, ratioLabel) {
  return `
    <span class="paygo-compare-step">
      <span class="paygo-step-label">2070년까지 법대로</span>
      <span class="paygo-big-num">월 ${val2070.toFixed(1)}만 원</span>
    </span>
    <span class="paygo-arrow" aria-hidden="true">→</span>
    <span class="paygo-compare-step">
      <span class="paygo-step-label">${depletionYear}년 기금 소진 후</span>
      <span class="paygo-big-num is-after">월 ${valPeak.toFixed(1)}만 원</span>
      <span class="paygo-ratio-badge">${ratioLabel}</span>
    </span>
  `;
}

function renderPopulationChart(popData, animatePaygo = false) {
  const paygo = popData.paygo;
  if (!paygo) return;

  const s2070 = paygo.statutory_2070;
  const peak = paygo.peak_after_depletion;
  const my65 = paygo.my_65;
  const mainEl = document.getElementById("paygo-compare-main");
  if (mainEl && s2070 && peak) {
    const ratioLabel = Number.isInteger(paygo.peak_ratio_to_2070)
      ? `${paygo.peak_ratio_to_2070}배`
      : `${Math.round(paygo.peak_ratio_to_2070)}배`;

    if (paygoAnimId) {
      cancelAnimationFrame(paygoAnimId);
      paygoAnimId = null;
    }

    const prev2070 = state.prevPaygo?.statutory_2070?.employee_monthly_man_won;
    const prevPeak = state.prevPaygo?.peak_after_depletion?.employee_monthly_man_won;
    if (animatePaygo && typeof prev2070 === "number" && typeof prevPeak === "number") {
      const startTime = performance.now();
      const durationMs = 800;
      const to2070 = s2070.employee_monthly_man_won;
      const toPeak = peak.employee_monthly_man_won;

      function stepPaygo(now) {
        const progress = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - Math.pow(1 - progress, 3);
        const cur2070 = prev2070 + (to2070 - prev2070) * eased;
        const curPeak = prevPeak + (toPeak - prevPeak) * eased;
        mainEl.innerHTML = formatPaygoCompareHtml(cur2070, curPeak, paygo.depletion_year, ratioLabel);
        if (progress < 1) {
          paygoAnimId = requestAnimationFrame(stepPaygo);
        } else {
          mainEl.innerHTML = formatPaygoCompareHtml(to2070, toPeak, paygo.depletion_year, ratioLabel);
          paygoAnimId = null;
        }
      }
      paygoAnimId = requestAnimationFrame(stepPaygo);
    } else {
      mainEl.innerHTML = formatPaygoCompareHtml(
        s2070.employee_monthly_man_won,
        peak.employee_monthly_man_won,
        paygo.depletion_year,
        ratioLabel
      );
    }
  }
  state.prevPaygo = paygo;

  const subEl = document.getElementById("paygo-compare-sub");
  if (subEl) {
    if (paygo.is_default_salary) {
      subEl.textContent = "평균 월급(319만 원) 직장인 · 본인 부담분 기준";
    } else {
      const manWon = Math.round(paygo.base_income / 10000).toLocaleString("ko-KR");
      subEl.textContent = `월급 ${manWon}만 원 직장인 · 본인 부담분 기준`;
    }
  }

  const clampEl = document.getElementById("paygo-clamp-note");
  if (clampEl) {
    if (paygo.clamped_note) {
      clampEl.textContent = paygo.clamped_note;
      clampEl.hidden = false;
    } else {
      clampEl.textContent = "";
      clampEl.hidden = true;
    }
  }

  const note2070El = document.getElementById("paygo-2070-note");
  if (note2070El) {
    note2070El.hidden = !(my65 && my65.is_year_2070);
  }

  const ctx = document.getElementById("population-chart").getContext("2d");
  const series = paygo.chart_series || [];
  const barYears = series.map((r) => r.year);
  const my65Year = my65 && my65.target_year ? my65.target_year : (state.birthYear ? state.birthYear + 65 : null);

  const labels = series.map((r) => String(r.year));
  const values = series.map((r) => r.employee_monthly_man_won);
  const bgColors = series.map((r) => (r.phase === "소진 전" ? "#00C471" : "#F25C54"));
  const borderColors = series.map(() => "transparent");
  const borderWidths = series.map(() => 0);

  const firstPostIdx = series.findIndex((r) => r.phase === "소진 후");
  const suggestedMax = Math.ceil(Math.max(72, ...values) * 1.15);

  if (state.popChart) {
    state.popChart.data.labels = labels;
    state.popChart.data.datasets[0].data = values;
    state.popChart.data.datasets[0].backgroundColor = bgColors;
    state.popChart.data.datasets[0].borderColor = borderColors;
    state.popChart.data.datasets[0].borderWidth = borderWidths;
    state.popChart.options.plugins.depletionDivider = {
      afterIndex: firstPostIdx > 0 ? firstPostIdx : null,
      depletionYear: paygo.depletion_year,
      fundReturnPct: paygo.fund_return_assumption_pct,
      years: barYears,
      my65Year,
    };
    state.popChart.options.plugins.tooltip.callbacks.label = (c) => {
      const item = series[c.dataIndex];
      if (!item) return "";
      return `본인 월 ${fmtWon(item.employee_monthly_won)} (${item.employee_monthly_man_won.toFixed(1)}만 원, 본인부담률 ${item.employee_rate_pct}%)`;
    };
    state.popChart.options.scales.y.suggestedMax = suggestedMax;
    state.popChart.update();
    console.log(`[CHART] 기금 소진 전후 막대 그래프 업데이트 완료 (월급=${paygo.base_income}, 내65세=${my65Year})`);
    return;
  }

  state.popChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "직장인 본인 월 부담액 (만 원)",
          data: values,
          backgroundColor: bgColors,
          borderColor: borderColors,
          borderWidth: borderWidths,
          borderRadius: 6,
          maxBarThickness: 54,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: { top: 18 } },
      plugins: {
        legend: { display: false },
        depletionDivider: {
          afterIndex: firstPostIdx > 0 ? firstPostIdx : null,
          depletionYear: paygo.depletion_year,
          fundReturnPct: paygo.fund_return_assumption_pct,
          years: barYears,
          my65Year,
        },
        tooltip: {
          callbacks: {
            label: (c) => {
              const item = series[c.dataIndex];
              if (!item) return "";
              return `본인 월 ${fmtWon(item.employee_monthly_won)} (${item.employee_monthly_man_won.toFixed(1)}만 원, 본인부담률 ${item.employee_rate_pct}%)`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { color: "#EEF0F3" },
          ticks: { font: { size: 12, weight: "500" }, color: "#6B7684", maxRotation: 0, minRotation: 0 },
        },
        y: {
          beginAtZero: true,
          suggestedMax,
          grid: { color: "#EEF0F3" },
          ticks: { font: { size: 12, weight: "500" }, color: "#6B7684" },
          title: { display: true, text: "직장인 본인 월 부담액 (만 원)", font: { size: 12, weight: "500" }, color: "#6B7684" },
        },
      },
    },
    plugins: [depletionDividerPlugin],
  });
  console.log(`[CHART] 기금 소진 전후 막대 그래프 렌더링 완료 (내65세=${my65Year})`);
}

function updateSliderPins(target65) {
  console.log(`[PIN] updateSliderPins 호출: target65=${target65}`);
  const minY = 2005;
  const maxY = 2072;
  const pctNow = ((2026 - minY) / (maxY - minY)) * 100;
  const pinNow = document.getElementById("pin-now");
  const pinNowLabel = document.getElementById("pin-now-label");
  if (pinNow) {
    pinNow.style.left = `${pctNow.toFixed(2)}%`;
    if (pinNowLabel) {
      pinNowLabel.style.transform = pctNow < 16 ? "translateX(20%)" : pctNow > 84 ? "translateX(-20%)" : "none";
    }
  }

  const pin65 = document.getElementById("pin-my-65");
  const pin65Label = document.getElementById("pin-my-65-label");
  if (!pin65) return;

  if (target65 < minY) {
    pin65.hidden = true;
    return;
  }

  const isOverMax = target65 > maxY;
  pin65.hidden = false;
  const pct65 = isOverMax ? 100 : ((target65 - minY) / (maxY - minY)) * 100;
  pin65.style.left = `${pct65.toFixed(2)}%`;
  if (pin65Label) {
    pin65Label.textContent = isOverMax ? `내 65세(${target65}) →` : `내 65세(${target65})`;
    pin65Label.style.transform = pct65 > 84 ? "translateX(-35%)" : pct65 < 16 ? "translateX(35%)" : "none";
    pin65Label.style.bottom = Math.abs(pct65 - pctNow) < 14 ? "34px" : "14px";
  }
}

async function fetchPopulation(options = {}) {
  try {
    console.log(`[POPULATION] 요청: scenario=${state.scenario}, birth_year=${state.birthYear}, salary=${state.paygoSalary}`);
    const res = await fetch("/api/population", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scenario: state.scenario,
        birth_year: state.birthYear,
        salary: state.paygoSalary,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "인구 조회 오류");

    state.populationData = data;
    const target65 = state.birthYear + 65;
    document.getElementById("target-65-year").textContent = `${target65}년`;
    document.getElementById("pension-birth-year").value = state.birthYear;

    const tick65 = document.getElementById("tick-my-65");
    tick65.textContent = `내 65세(${target65})`;
    tick65.dataset.year = String(target65);
    updateSliderPins(target65);

    const capNoteEl = document.getElementById("pop-2072-cap-note");
    if (capNoteEl) {
      capNoteEl.hidden = target65 <= 2072;
    }

    const yearItem =
      data.series.find((s) => s.year === state.selectedYear) ||
      data.series[data.series.length - 1];
    renderShoulderStage(yearItem);
    renderPopulationChart(data, Boolean(options.animatePaygo));
  } catch (err) {
    console.error("[ERROR] 인구 데이터 조회 실패:", err);
  }
}

/* ==========================================================================
 * 탭 2: 국민연금 + 생활 시뮬레이션 + 생애주기 자산계획
 * ========================================================================== */
async function handlePensionSubmit(e) {
  e.preventDefault();
  const birth_year = Number(document.getElementById("pension-birth-year").value);
  const start_age = Number(document.getElementById("start-age-input").value);
  const monthly_salary = parseMoney(document.getElementById("salary-input").value);
  const retire_age = Number(document.getElementById("retire-age-input").value);
  const wage_growth_rate = Number(document.getElementById("wage-growth-input").value) / 100;
  const inflation_rate = Number(document.getElementById("inflation-input").value) / 100;

  try {
    console.log(`[PENSION] 요청: birth=${birth_year}, start=${start_age}, retire=${retire_age}, salary=${monthly_salary}`);
    const res = await fetch("/api/pension", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        birth_year,
        start_age,
        retire_age,
        monthly_salary,
        wage_growth_rate,
        inflation_rate,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "연금 계산 오류");

    state.pensionData = data;
    setDynamicCautions("result", data.cautions);

    const sec = document.getElementById("pension-result-section");
    const flip = document.getElementById("pension-flip-card");
    sec.hidden = false;
    flip.classList.remove("flipped");

    document.getElementById("pension-status-badge").textContent = data.status_message;
    document.getElementById("pension-present-monthly").textContent = fmtManWon(data.monthly_pension_present);
    document.getElementById("pension-nominal-monthly").textContent =
      `수급 시점(${data.pension_start_year}년) 명목 금액: ${fmtWon(data.monthly_pension_nominal)} (${fmtWon(data.monthly_pension_present)} / 오늘 가치)`;
    document.getElementById("pension-contrib-period").textContent =
      `${data.contribution_years}년 (${data.contribution_months}개월)`;
    document.getElementById("pension-emp-contrib-present").textContent = fmtWon(data.employee_contribution_present);
    document.getElementById("pension-start-info").textContent = `${data.pension_start_age}세 (${data.pension_start_year}년)`;

    requestAnimationFrame(() => {
      setTimeout(() => flip.classList.add("flipped"), 60);
    });
    console.log(`[PENSION] 완료: 월(오늘가치)=${data.monthly_pension_present}, 월(명목)=${data.monthly_pension_nominal}`);

    // 인구구조 연결 배너 업데이트
    const demoBanner = document.getElementById("tab2-demo-link-banner");
    if (demoBanner && state.populationData && Array.isArray(state.populationData.series)) {
      const targetYear = data.pension_start_year;
      const matched = state.populationData.series.find((s) => s.year === targetYear) || state.populationData.series[state.populationData.series.length - 1];
      if (matched) {
        const per10 = (matched.old_age_dependency_ratio / 10).toFixed(1);
        demoBanner.innerHTML =
          `📌 <strong>인구구조 연결:</strong> 내가 65세가 되는 <strong>${matched.year}년</strong>에는 청년 10명이 어르신 <strong>${per10}명</strong>을 부양하고, 기금 소진(2071년) 부담이 커져 희망 생활비 대비 부족분을 꼭 채워야 해요.`;
      }
    }

    // STEP 1 희망 월 생활비 -> 통합 STEP 3 부족분 목표 & 성향별 전략 렌더링
    const desiredInput = document.getElementById("desired-living-input");
    const desiredVal = desiredInput ? parseMoney(desiredInput.value) || 2500000 : 2500000;
    renderDesiredComparison(data.monthly_pension_present, desiredVal);

    const planSec = document.getElementById("plan-section");
    if (planSec) {
      planSec.hidden = false;
      await fetchReturns();
      renderShortfallGoalAndStrategies(data.monthly_pension_present, desiredVal);
      await fetchPlan({ animateChange: false });
    }
  } catch (err) {
    console.error("[ERROR] 연금 계산 실패:", err);
    alert(err.message);
  }
}

function renderDesiredComparison(pensionMonthlyPresent, desiredMonthly) {
  const target = Math.max(1, Number(desiredMonthly) || 2500000);
  const nps = Math.max(0, Number(pensionMonthlyPresent) || 0);
  const diff = nps - target;
  const pct = Math.min(100, Math.round((nps / target) * 100));

  const headlineEl = document.getElementById("desired-compare-headline");
  const badgeEl = document.getElementById("desired-gap-badge");
  const fillEl = document.getElementById("desired-bar-fill");
  const npsEl = document.getElementById("dc-nps-val");
  const targetEl = document.getElementById("dc-target-val");
  if (!headlineEl || !badgeEl || !fillEl) return;

  if (npsEl) npsEl.textContent = fmtManWon(nps);
  if (targetEl) targetEl.textContent = fmtManWon(target);
  fillEl.style.width = `${pct}%`;

  if (diff >= 0) {
    headlineEl.textContent = `희망 생활비(${fmtManWon(target)})를 국민연금만으로 채울 수 있어요!`;
    badgeEl.textContent = `${fmtManWon(diff)} 여유`;
    badgeEl.classList.add("is-surplus");
    fillEl.classList.remove("is-short");
  } else {
    headlineEl.textContent = `희망 생활비보다 ${fmtManWon(Math.abs(diff))}이 부족해요`;
    badgeEl.textContent = `${fmtManWon(Math.abs(diff))} 부족 (${pct}% 충당)`;
    badgeEl.classList.remove("is-surplus");
    fillEl.classList.add("is-short");
  }
}

const STRATEGY_PRESETS = [
  {
    id: "safe",
    icon: "🐢",
    name: "안정형",
    desc: "예금 70 · 채권 20 · 주식 10",
    note: "원금 손실 걱정이 적지만 월 저축액이 가장 커요",
    weights: { deposit: 70, bond: 20, stock: 10 },
  },
  {
    id: "balanced",
    icon: "⚖️",
    name: "균형형",
    desc: "예금 40 · 채권 20 · 주식 40",
    note: "안정성과 수익률의 균형을 맞춘 추천 전략",
    weights: { deposit: 40, bond: 20, stock: 40 },
  },
  {
    id: "aggressive",
    icon: "🚀",
    name: "공격형",
    desc: "예금 10 · 채권 20 · 주식 70",
    note: "월 부담은 가장 적지만 시장 변동성을 견뎌야 해요",
    weights: { deposit: 10, bond: 20, stock: 70 },
  },
];

function renderShortfallGoalAndStrategies(pensionMonthlyPresent, desiredMonthly) {
  const birthYear = Number(document.getElementById("pension-birth-year").value || 2005);
  const currentAge = Math.max(18, 2026 - birthYear);
  const retireAge = Number(document.getElementById("retire-age-input").value || 60);
  const pensionStartAge = state.pensionData?.pension_start_age || 65;
  const totalRetireYears = Math.max(1, 90 - retireAge);
  const monthsToRetire = Math.max(12, (retireAge - currentAge) * 12);

  const shortfallMonthly = Math.max(0, Math.round(desiredMonthly - pensionMonthlyPresent));
  const gapYears = Math.max(0, Math.min(90, pensionStartAge) - retireAge);
  const pensionYears = Math.max(0, 90 - Math.max(retireAge, pensionStartAge));
  const goalAmount = gapYears * 12 * desiredMonthly + pensionYears * 12 * shortfallMonthly;

  const formulaEl = document.getElementById("sg-formula-text");
  const targetEl = document.getElementById("sg-target-amount");
  const subEl = document.getElementById("sg-sub-text");
  if (formulaEl && targetEl && subEl) {
    if (goalAmount > 0) {
      if (gapYears > 0 && shortfallMonthly > 0) {
        formulaEl.textContent = `공백기(${retireAge}~${pensionStartAge}세, ${gapYears}년) + 연금 부족분(${pensionStartAge}~90세, ${pensionYears}년)`;
      } else if (gapYears > 0) {
        formulaEl.textContent = `연금 전 공백기(${retireAge}~${pensionStartAge}세, ${gapYears}년) × ${fmtManWon(desiredMonthly)} × 12개월`;
      } else {
        formulaEl.textContent = `부족분 ${fmtManWon(shortfallMonthly)} × ${totalRetireYears}년(${retireAge}~90세) × 12개월`;
      }
      targetEl.textContent = fmtEokMan(goalAmount);
      subEl.textContent = `은퇴(${retireAge}세) 전까지 약 ${fmtEokMan(goalAmount)}을 모으기 위한 성향별 월 저축액입니다.`;
    } else {
      formulaEl.textContent = `국민연금만으로 ${retireAge}~90세 희망 생활비를 100% 충당해요!`;
      targetEl.textContent = "추가 부족 없음";
      subEl.textContent = "여유 자금(예: 월 30만 원 기준)을 성향별로 모았을 때 은퇴 자금 변화를 비교해 보세요.";
    }
  }

  const assets = state.returnsData?.assets || {
    deposit: { cagr_pct: 2.85 },
    bond: { cagr_pct: 3.36 },
    stock: { cagr_pct: 5.74 },
  };
  const inflationPct = Number(document.getElementById("inflation-input")?.value || 2.0);
  const calcTarget = goalAmount > 0 ? goalAmount : 300000 * monthsToRetire;

  if (!state.selectedStrategy) {
    state.selectedStrategy = { id: "balanced", weights: { deposit: 40, bond: 20, stock: 40 }, monthlySaving: 300000 };
  }

  const grid = document.getElementById("strategy-cards-grid");
  if (!grid) return;

  grid.innerHTML = STRATEGY_PRESETS.map((p) => {
    const nomPct =
      (p.weights.deposit * assets.deposit.cagr_pct +
        p.weights.bond * assets.bond.cagr_pct +
        p.weights.stock * assets.stock.cagr_pct) /
      100;
    const realAnnual = Math.max(0.002, (nomPct - inflationPct) / 100);
    const rMonth = realAnnual / 12;
    const factor = (Math.pow(1 + rMonth, monthsToRetire) - 1) / rMonth;
    const neededMonthly = goalAmount > 0 ? Math.round(calcTarget / factor) : 300000;
    const totalPrincipal = neededMonthly * monthsToRetire;
    const isActive = state.selectedStrategy.id === p.id;
    if (isActive) {
      state.selectedStrategy.weights = p.weights;
      state.selectedStrategy.monthlySaving = neededMonthly;
    }
    return `
      <button type="button" class="strategy-card${isActive ? " active" : ""}" data-id="${p.id}" data-saving="${neededMonthly}">
        <div class="sc-top">
          <span class="sc-name">${p.icon} ${p.name}</span>
          <span class="sc-rate">연 ${nomPct.toFixed(2)}%</span>
        </div>
        <div class="sc-mix">${p.desc}</div>
        <div class="sc-monthly"><strong>${fmtManWon(neededMonthly)}</strong> 저축</div>
        <div class="sc-principal">은퇴까지 원금 ${fmtEokMan(totalPrincipal)}</div>
        <p class="sc-note">${p.note}</p>
      </button>
    `;
  }).join("");

  grid.querySelectorAll(".strategy-card").forEach((card) => {
    card.addEventListener("click", async () => {
      const preset = STRATEGY_PRESETS.find((x) => x.id === card.dataset.id);
      if (!preset) return;
      state.selectedStrategy = {
        id: preset.id,
        weights: preset.weights,
        monthlySaving: Number(card.dataset.saving || 300000),
      };
      grid.querySelectorAll(".strategy-card").forEach((c) => c.classList.toggle("active", c === card));
      state.customReturnOverride = null;
      syncCustomWeightSlidersFromStrategy();
      showMascotToast(`포리가 ${preset.name} 전략으로 그래프를 그리고 있어요!`);
      try {
        await fetchPlan({ animateChange: false });
      } finally {
        hideMascotToast();
      }
    });
  });

  state.shortfallContext = { goalAmount, monthsToRetire, assets, inflationPct };
  syncCustomWeightSlidersFromStrategy();
}

function syncCustomWeightSlidersFromStrategy() {
  const strat = state.selectedStrategy;
  if (!strat) return;
  ASSET_KEYS.forEach((k) => {
    const el = document.getElementById(`w-${k}`);
    if (el) {
      el.value = String(strat.weights[k] ?? 0);
      el.style.setProperty("--range-pct", `${Number(el.value || 0)}%`);
    }
  });
  updateCustomStrategyMetrics(strat.weights);
}

function updateCustomStrategyMetrics(weights, overrideNomPct = null) {
  const ctx = state.shortfallContext;
  if (!ctx) return { neededMonthly: 300000, nomPct: 4.11 };

  const autoNomPct =
    (weights.deposit * ctx.assets.deposit.cagr_pct +
      weights.bond * ctx.assets.bond.cagr_pct +
      weights.stock * ctx.assets.stock.cagr_pct) /
    100;
  const nomPct =
    overrideNomPct !== null && Number.isFinite(overrideNomPct) ? Math.max(0, Math.min(20, overrideNomPct)) : autoNomPct;
  const realAnnual = Math.max(0.002, (nomPct - ctx.inflationPct) / 100);
  const rMonth = realAnnual / 12;
  const factor = (Math.pow(1 + rMonth, ctx.monthsToRetire) - 1) / rMonth;
  const neededMonthly = ctx.goalAmount > 0 ? Math.round(ctx.goalAmount / factor) : 300000;

  const retInput = document.getElementById("custom-return-input");
  const monEl = document.getElementById("custom-needed-monthly");
  if (retInput && overrideNomPct === null) retInput.value = nomPct.toFixed(2);
  if (monEl) monEl.textContent = `${fmtManWon(neededMonthly)}`;

  ASSET_KEYS.forEach((k) => {
    const valEl = document.getElementById(`w-${k}-val`);
    const pct = Number(weights[k] || 0);
    const amt = Math.round((neededMonthly * pct) / 100);
    if (valEl) valEl.textContent = `${pct}% · ${fmtManWon(amt)}`;
  });

  return { neededMonthly, nomPct };
}

async function fetchLifeSimulation(monthlyPresent, monthlyNominal) {
  try {
    console.log(`[LIFE] 요청: monthly_present=${monthlyPresent}`);
    const res = await fetch("/api/life", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        monthly_pension_present: monthlyPresent,
        monthly_pension_nominal: monthlyNominal,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "생활 시뮬레이션 오류");

    state.lifeData = data;
    setDynamicCautions("life", data.cautions);

    const sec = document.getElementById("life-sim-section");
    sec.hidden = false;

    const gradeCard = document.getElementById("life-grade-card");
    gradeCard.classList.remove("tier-low", "tier-mid");
    if (data.grade === "최소 미달") {
      gradeCard.classList.add("tier-low");
      document.getElementById("life-grade-icon").textContent = "🚨";
      document.getElementById("life-grade-title").textContent = "국민연금만으로는 기본 생활비도 부족해요";
      document.getElementById("life-grade-desc").textContent = "개인연금·저축으로 추가 노후 자산을 꼭 준비해야 합니다.";
    } else if (data.grade === "최소 생활") {
      gradeCard.classList.add("tier-mid");
      document.getElementById("life-grade-icon").textContent = "🙂";
      document.getElementById("life-grade-title").textContent = "최소 생활은 가능하지만 여유는 부족해요";
      document.getElementById("life-grade-desc").textContent = "적정 노후 생활비까지 부족한 부분을 자산계획으로 채워보세요.";
    } else {
      document.getElementById("life-grade-icon").textContent = "🎉";
      document.getElementById("life-grade-title").textContent = "적정 생활비 이상을 국민연금으로 충당해요";
      document.getElementById("life-grade-desc").textContent = "은퇴 공백기(60~65세)와 물가·위기 대비 계획도 함께 점검해 보세요.";
    }

    document.getElementById("life-grade-badge").textContent = data.grade;
    document.getElementById("life-min-ratio").textContent = `${data.min_living_ratio_pct}%`;
    document.getElementById("life-adequate-shortfall").textContent =
      data.shortfall_to_adequate > 0 ? `${fmtWon(data.shortfall_to_adequate)} 부족` : "부족 없음";

    const barsEl = document.getElementById("expense-bars");
    barsEl.innerHTML = "";
    data.items.forEach((it) => {
      const icon = EXPENSE_ICONS[it.key] || "📌";
      const isCovered = it.covered_amount >= it.target_amount;
      const amountText = isCovered
        ? `월 ${fmtWon(it.target_amount)} (적정 생활비 전액 충당)`
        : `월 ${fmtWon(it.covered_amount)} / 적정 ${fmtWon(it.target_amount)}`;
      const row = document.createElement("div");
      row.className = "list-row";
      row.innerHTML = `
        <div class="list-row-main">
          <span class="list-row-icon" aria-hidden="true">${icon}</span>
          <div class="list-row-body">
            <div class="list-row-title">${it.label} (${it.ratio_pct}%)</div>
            <div class="list-row-amount">${amountText}</div>
          </div>
        </div>
      `;
      barsEl.appendChild(row);
    });

    console.log(`[LIFE] 완료: grade=${data.grade}, min_ratio=${data.min_living_ratio_pct}%`);
  } catch (err) {
    console.error("[ERROR] 생활 시뮬레이션 실패:", err);
  }
}

function animateCount(el, fromVal, toVal, durationMs = 800) {
  const start = performance.now();
  const diff = toVal - fromVal;
  if (diff === 0) {
    el.textContent = fmtWon(toVal);
    return;
  }
  function step(now) {
    const progress = Math.min(1, (now - start) / durationMs);
    const eased = 1 - Math.pow(1 - progress, 3);
    el.textContent = fmtWon(fromVal + diff * eased);
    if (progress < 1) {
      requestAnimationFrame(step);
    } else {
      el.textContent = fmtWon(toVal);
    }
  }
  requestAnimationFrame(step);
}

function flashCard(cardEl) {
  if (!cardEl) return;
  cardEl.classList.remove("card-updated");
  void cardEl.offsetWidth;
  cardEl.classList.add("card-updated");
}

function markPlanDirty() {
  const bar = document.getElementById("plan-dirty-bar");
  if (bar) bar.hidden = false;
}

function clearPlanDirty() {
  const bar = document.getElementById("plan-dirty-bar");
  if (bar) bar.hidden = true;
}

function renderAssetCards(returnsData, planData, prevPlanData = null, animateChange = false) {
  if (!returnsData) return;
  const grid = document.getElementById("asset-cards-grid");
  grid.innerHTML = "";
  const retireBalances = planData ? planData.at_retire_asset_balances_present || {} : {};
  const principals = planData ? planData.asset_principals_present || {} : {};
  const prevBalances = prevPlanData ? prevPlanData.at_retire_asset_balances_present || {} : {};

  const ASSET_ICONS = { deposit: "🏦", bond: "📜", stock: "📈" };

  ASSET_KEYS.forEach((key) => {
    const a = returnsData.assets[key];
    const icon = ASSET_ICONS[key] || "💼";
    const tempBadge = a.is_temp ? `<span class="badge-temp">임시값</span>` : "";
    const curAmt = retireBalances[key];
    const principalAmt = principals[key];
    const prevAmt = prevBalances[key];
    const shouldAnimate = animateChange && prevPlanData && curAmt !== undefined && prevAmt !== undefined;

    let profitHtml = "";
    if (curAmt !== undefined && principalAmt !== undefined && principalAmt > 0) {
      const gain = curAmt - principalAmt;
      const gainPct = ((gain / principalAmt) * 100).toFixed(1);
      const isGain = gain >= 0;
      const sign = isGain ? "+" : "-";
      const badgeCls = isGain ? "delta-up" : "delta-down";
      profitHtml = `
        <div class="list-row-sub">원금 ${fmtEokMan(principalAmt)} → ${fmtEokMan(curAmt)}</div>
        <span class="delta-badge ${badgeCls}">${sign}${fmtEokMan(gain)} (${sign}${Math.abs(Number(gainPct)).toFixed(1)}%)</span>
      `;
    } else if (curAmt !== undefined && principalAmt === 0) {
      profitHtml = `<div class="list-row-sub">투입 원금 0원</div>`;
    }

    const card = document.createElement("div");
    card.className = "asset-card list-row";
    card.innerHTML = `
      <div class="list-row-main">
        <span class="list-row-icon" aria-hidden="true">${icon}</span>
        <div class="list-row-body">
          <div class="list-row-title">${a.label} ${tempBadge} <span class="asset-cagr-tag">연평균 ${a.cagr_pct}%</span></div>
          <div class="asset-card-amount list-row-amount">${curAmt !== undefined ? fmtWon(curAmt) : "-"}</div>
          ${profitHtml}
        </div>
      </div>
    `;
    grid.appendChild(card);

    if (shouldAnimate) {
      const amtEl = card.querySelector(".asset-card-amount");
      animateCount(amtEl, prevAmt, curAmt, 800);
      if (Math.round(curAmt - prevAmt) !== 0) {
        flashCard(card);
      }
    }
  });
}

async function fetchReturns() {
  if (state.returnsData) return state.returnsData;
  try {
    console.log("[RETURNS] 자산별 수익률 및 MDD 조회");
    const res = await fetch("/api/returns");
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "수익률 조회 오류");
    state.returnsData = data;
    renderAssetCards(data, state.planData);
    console.log("[RETURNS] 로드 완료:", data.period);
    return data;
  } catch (err) {
    console.error("[ERROR] 수익률 조회 실패:", err);
    return null;
  }
}

function balanceWeightSliders(changedKey) {
  const sliders = {};
  ASSET_KEYS.forEach((k) => {
    sliders[k] = document.getElementById(`w-${k}`);
  });
  const changedVal = Number(sliders[changedKey].value);
  const remain = 100 - changedVal;
  const others = ASSET_KEYS.filter((k) => k !== changedKey);
  const otherSum = others.reduce((acc, k) => acc + Number(sliders[k].value), 0);

  let allocated = 0;
  others.forEach((k, idx) => {
    let nextVal;
    if (idx === others.length - 1) {
      nextVal = Math.max(0, remain - allocated);
    } else if (otherSum === 0) {
      nextVal = Math.floor(remain / others.length);
    } else {
      nextVal = Math.round((Number(sliders[k].value) / otherSum) * remain);
    }
    sliders[k].value = nextVal;
    allocated += nextVal;
  });

  updateWeightValueLabels();
}

function updateWeightValueLabels() {
  const sliderEl = document.getElementById("plan-saving-slider");
  if (!sliderEl) return;
  const saving = Number(sliderEl.value) || 0;
  ASSET_KEYS.forEach((k) => {
    const inputEl = document.getElementById(`w-${k}`);
    const valEl = document.getElementById(`w-${k}-val`);
    if (!inputEl || !valEl) return;
    const pct = Number(inputEl.value) || 0;
    const amt = Math.round((saving * pct) / 100);
    valEl.textContent = `${pct}% · 월 ${fmtWon(amt)}`;
  });
}

function getWeightsFromUi() {
  if (!document.getElementById("w-deposit")) {
    return (state.selectedStrategy && state.selectedStrategy.weights) || { deposit: 40, bond: 20, stock: 40 };
  }
  const weights = {};
  ASSET_KEYS.forEach((k) => {
    weights[k] = Number(document.getElementById(`w-${k}`).value);
  });
  return weights;
}

function renderLifecycleTimeline(planData, chart) {
  const wrap = document.getElementById("lifecycle-timeline-wrap");
  const bar = document.getElementById("lifecycle-timeline-bar");
  if (!wrap || !bar) return;

  if (chart && chart.chartArea) {
    wrap.style.paddingLeft = `${chart.chartArea.left}px`;
    wrap.style.paddingRight = `${Math.max(0, chart.width - chart.chartArea.right)}px`;
  }

  const startAge = planData.current_age;
  const retireAge = planData.retire_age;
  const pensionAge = planData.pension_start_age; // 65
  const endAge = planData.life_expectancy;       // 90
  const totalSpan = Math.max(1, endAge - startAge);

  const segments = [];
  if (retireAge > startAge) {
    segments.push({
      cls: "tl-work",
      label: `일하며 저축 (${startAge}~${retireAge}세)`,
      years: retireAge - startAge,
    });
  }
  // 은퇴나이가 65세 이상이면 연금 대기 구간 표시하지 않음
  if (retireAge < pensionAge) {
    const waitEnd = Math.min(pensionAge, endAge);
    if (waitEnd > retireAge) {
      segments.push({
        cls: "tl-wait",
        label: `은퇴 · 연금 대기 (${retireAge}~${waitEnd}세)`,
        years: waitEnd - retireAge,
      });
    }
  }
  const pensionStart = Math.max(retireAge, pensionAge);
  if (endAge > pensionStart) {
    segments.push({
      cls: "tl-pension",
      label: `연금 받는 중 (${pensionStart}~${endAge}세)`,
      years: endAge - pensionStart,
    });
  }

  const isNarrow = wrap.clientWidth > 0 ? wrap.clientWidth < 460 : window.innerWidth <= 640;
  bar.innerHTML = segments
    .map((s) => {
      const pct = (s.years / totalSpan) * 100;
      let innerText = "";
      if (isNarrow) {
        innerText = pct >= 12 ? (s.cls === "tl-work" ? "저축" : s.cls === "tl-wait" ? "대기" : "연금") : "";
      } else {
        innerText = pct >= 18 ? s.label : pct >= 7 ? (s.cls === "tl-wait" ? "대기" : `${s.years}년`) : "";
      }
      return `<div class="tl-seg ${s.cls}" style="width: ${pct}%" title="${s.label}">${innerText}</div>`;
    })
    .join("");

  let legend = document.getElementById("lifecycle-legend");
  if (!legend) {
    legend = document.createElement("div");
    legend.id = "lifecycle-legend";
    legend.className = "lifecycle-legend";
    wrap.appendChild(legend);
  }
  legend.innerHTML = segments
    .map((s) => `<span class="tl-leg-item"><i class="tl-dot ${s.cls}"></i>${s.label}</span>`)
    .join("");
}

const pensionStartLinePlugin = {
  id: "pensionStartLine",
  afterDatasetsDraw(chart, _args, opts) {
    if (!opts || !opts.pensionAge) return;
    const { ctx, chartArea, scales } = chart;
    const labels = chart.data.labels.map(Number);
    const idx = labels.indexOf(opts.pensionAge);
    if (idx === -1) return;

    const x = scales.x.getPixelForValue(idx);
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = "#00C471";
    ctx.lineWidth = 2;
    ctx.moveTo(x, chartArea.top);
    ctx.lineTo(x, chartArea.bottom);
    ctx.stroke();

    const man = Math.round((opts.pensionPresent || 0) / 10000).toLocaleString("ko-KR");
    const labelText = `연금 시작 · 월 ${man}만 원`;
    ctx.font = '700 11px "Pretendard", sans-serif';
    const textW = ctx.measureText(labelText).width;
    const boxW = textW + 14;
    const boxH = 22;
    const boxX = Math.min(Math.max(x - boxW / 2, chartArea.left + 4), chartArea.right - boxW - 4);
    const boxY = chartArea.top + 6;
    ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
    ctx.strokeStyle = "#00C471";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#00874E";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(labelText, boxX + boxW / 2, boxY + boxH / 2);
    ctx.restore();
  },
  afterRender(chart, _args, opts) {
    if (opts && opts.planData) {
      renderLifecycleTimeline(opts.planData, chart);
    }
  },
};

function renderSimpleCrisisCard(data) {
  const card = document.getElementById("crisis-simple-card");
  if (!card) return;
  const rows = data?.crisis_comparison?.rebalance?.comparison_table?.rows;
  if (!data?.crisis_enabled || !Array.isArray(rows) || rows.length < 4) {
    card.hidden = true;
    return;
  }

  const lossRow = rows.find((r) => r.label.includes("위기 손실액")) || rows[2];
  const endRow = rows.find((r) => r.label.includes("90세 잔액")) || rows[3];

  const noRebDrop = Math.abs(Number(lossRow.no_rebalance_val || 0));
  const rebDrop = Math.abs(Number(lossRow.rebalance_val || 0));

  document.getElementById("cs-noreb-drop").textContent = `폭락 손실 -${fmtEokMan(noRebDrop)}`;
  document.getElementById("cs-noreb-end").textContent = endRow.no_rebalance_text || "-";

  document.getElementById("cs-reb-drop").textContent = `폭락 손실 -${fmtEokMan(rebDrop)}`;
  document.getElementById("cs-reb-end").textContent = endRow.rebalance_text || "-";

  const savedAmt = Math.max(0, Math.round(noRebDrop - rebDrop));
  const tipEl = document.getElementById("cs-tdf-tip");
  if (tipEl) {
    tipEl.innerHTML =
      savedAmt > 0
        ? `💡 <strong>TDF 리밸런싱 효과:</strong> 젊을 땐 주식, 은퇴가 가까워질수록 예금·채권 비중을 늘리면 폭락 직후 손실을 약 <strong>${fmtEokMan(savedAmt)}</strong> 줄일 수 있어요!`
        : `💡 <strong>TDF 전략 핵심:</strong> 젊을 땐 주식 비중을 높이고, 은퇴가 가까워질수록 예금·채권 비중을 늘리면 폭락 충격을 크게 줄일 수 있어요.`;
  }
  card.hidden = false;
}

function renderPlanChart(planData) {
  const ctx = document.getElementById("plan-chart").getContext("2d");
  const labels = planData.timeline.map((t) => String(t.age));
  const normalSeries = planData.timeline.map((t) => t.balance_present);
  const depAge = planData.depletion_age;
  const pensionPresent = state.pensionData ? state.pensionData.monthly_pension_present : 0;

  const datasets = [
    {
      label: "평상시 자산 (오늘 가치)",
      data: normalSeries,
      borderColor: "#00C471",
      backgroundColor: "rgba(0, 196, 113, 0.10)",
      borderWidth: 3,
      fill: true,
      tension: 0.2,
      pointRadius: planData.timeline.map((t) => (t.age === depAge ? 7 : 2)),
      pointBackgroundColor: planData.timeline.map((t) => (t.age === depAge ? "#F25C54" : "#00C471")),
    },
  ];

  if (planData.crisis_enabled && planData.crisis_comparison) {
    const crisisTimeline = planData.crisis_comparison.crisis.timeline;
    const crisisDep = planData.crisis_comparison.crisis.depletion_age;
    datasets.push({
      label: "위기 시 자산 (은퇴 직후 폭락 가정)",
      data: crisisTimeline.map((t) => t.balance_present),
      borderColor: "#F25C54",
      borderWidth: 3,
      borderDash: [5, 4],
      fill: false,
      tension: 0.2,
      pointRadius: crisisTimeline.map((t) => (t.age === crisisDep ? 7 : 2)),
      pointBackgroundColor: "#F25C54",
    });
  }

  if (state.planChart) state.planChart.destroy();

  state.planChart = new Chart(ctx, {
    type: "line",
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        pensionStartLine: {
          pensionAge: planData.pension_start_age,
          pensionPresent,
          planData,
        },
        tooltip: {
          callbacks: {
            label: (c) => `${c.dataset.label}: ${fmtWon(c.raw)}`,
            afterBody: (items) => {
              if (!items || !items.length) return [];
              const idx = items[0].dataIndex;
              const entry = planData.timeline[idx];
              if (!entry || entry.age < planData.retire_age) return [];
              return [
                `생활비 ${fmtWon(entry.monthly_living_present)} = 연금 ${fmtWon(entry.monthly_pension_present)} + 내 자산 ${fmtWon(entry.monthly_asset_withdrawal_present)}`,
              ];
            },
          },
        },
      },
      scales: {
        x: {
          grid: { color: "#EEF0F3" },
          ticks: { maxTicksLimit: 11, font: { size: 12, weight: "500" }, color: "#6B7684" },
          title: { display: true, text: "나이 (세)", font: { size: 12, weight: "500" }, color: "#6B7684" },
        },
        y: {
          beginAtZero: true,
          grid: { color: "#EEF0F3" },
          title: { display: true, text: "자산 잔액 (오늘 가치, 원)", font: { size: 12, weight: "500" }, color: "#6B7684" },
          ticks: {
            font: { size: 12, weight: "500" },
            color: "#6B7684",
            callback: (val) => `${Math.round(Number(val) / 10000).toLocaleString("ko-KR")}만`,
          },
        },
      },
    },
    plugins: [pensionStartLinePlugin],
  });
  console.log(`[CHART] 생애주기 차트 렌더링 완료 (crisis=${planData.crisis_enabled})`);
}

function renderRetirementEquation(eq) {
  if (!eq) return;
  document.getElementById("eq-needed-total").textContent = fmtEokMan(eq.needed_total_present);
  document.getElementById("pension-total-present").textContent = fmtEokMan(eq.pension_total_present);
  document.getElementById("pension-total-sub").textContent =
    `${eq.pension_start_age}세부터 수령 · ${eq.life_expectancy}세까지 ${eq.pension_years}년`;

  const badge = document.getElementById("eq-status-badge");
  const legShort = document.getElementById("eq-legend-shortfall");
  const needLine = document.getElementById("eq-need-line");
  const barPen = document.getElementById("eq-bar-pension");
  const barAst = document.getElementById("eq-bar-assets");
  const barGain = document.getElementById("eq-bar-post-gain");
  const barShort = document.getElementById("eq-bar-shortfall");
  const barSurplus = document.getElementById("eq-bar-surplus");

  barPen.style.width = `${eq.pension_bar_pct}%`;
  barPen.textContent = eq.pension_bar_pct >= 11 ? `연금 ${eq.pension_bar_pct}%` : "";
  barAst.style.width = `${eq.assets_bar_pct}%`;
  barAst.textContent = eq.assets_bar_pct >= 11 ? `자산 ${eq.assets_bar_pct}%` : "";
  if (barGain) {
    barGain.style.width = `${eq.post_retire_gain_bar_pct || 0}%`;
    barGain.textContent = (eq.post_retire_gain_bar_pct || 0) >= 11 ? `수익 ${eq.post_retire_gain_bar_pct}%` : "";
  }

  if (eq.is_surplus) {
    badge.className = "eq-status-badge surplus";
    badge.textContent = `여유 ${fmtWon(eq.surplus_present)}`;
    legShort.hidden = true;
    barShort.style.width = "0%";
    barShort.textContent = "";
    if (needLine) {
      needLine.hidden = false;
      needLine.style.left = `${eq.needed_line_pct}%`;
    }
    if (barSurplus) {
      barSurplus.hidden = (eq.surplus_bar_pct || 0) <= 0;
      barSurplus.style.left = `${eq.needed_line_pct}%`;
      barSurplus.style.width = `${eq.surplus_bar_pct || 0}%`;
      barSurplus.textContent = (eq.surplus_bar_pct || 0) >= 10 ? `여유 ${fmtEokMan(eq.surplus_present)}` : "";
    }
  } else {
    badge.className = "eq-status-badge shortfall";
    badge.textContent = `부족 ${fmtWon(eq.shortfall_present)}`;
    legShort.hidden = false;
    if (needLine) needLine.hidden = true;
    if (barSurplus) barSurplus.hidden = true;
    barShort.style.width = `${eq.shortfall_bar_pct}%`;
    barShort.textContent = eq.shortfall_bar_pct >= 10 ? `부족 ${fmtEokMan(eq.shortfall_present)}` : "";
  }
}

async function fetchPlan(options = {}) {
  const birthYear = Number(document.getElementById("pension-birth-year").value);
  const current_age = Math.max(18, 2026 - birthYear);
  const retire_age = Number(document.getElementById("retire-age-input").value);
  document.getElementById("plan-age-summary").innerHTML =
    `적용 나이: 현재 <strong>${current_age}세</strong> (${birthYear}년생) → 은퇴 <strong>${retire_age}세</strong> · <strong>기대수명 90세 기준</strong>`;
  const life_expectancy = 90;
  const current_assets = 0;
  const strat = state.selectedStrategy || { weights: { deposit: 40, bond: 20, stock: 40 }, monthlySaving: 300000 };
  const monthly_saving = strat.monthlySaving;
  const target_monthly_living = parseMoney(document.getElementById("desired-living-input")?.value) || 2500000;
  const inflation_rate = Number(document.getElementById("inflation-input").value) / 100;
  const monthly_pension_present = state.pensionData ? state.pensionData.monthly_pension_present : 0;
  const weights = strat.weights;

  try {
    console.log(`[PLAN] 요청: age=${current_age}->${retire_age}, saving=${monthly_saving}`);
    const res = await fetch("/api/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        current_age,
        retire_age,
        life_expectancy,
        current_assets,
        monthly_saving,
        weights,
        target_monthly_living,
        monthly_pension_present,
        inflation_rate,
        crisis: state.crisisEnabled,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "생애주기 계획 계산 오류");

    state.planData = data;
    setDynamicCautions("plan", data.cautions);
    renderSimpleCrisisCard(data);
    renderPlanChart(data);
    return;
  } catch (err) {
    console.error("[ERROR] 생애주기 계획 오류:", err);
    return;
  }
}

/* ==========================================================================
 * 챗봇 & 하단 출처 표
 * ========================================================================== */
function formatChatHtml(text) {
  const escaped = String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return escaped
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/`(.*?)`/g, "<code>$1</code>");
}

async function handleChatSubmit(e) {
  e.preventDefault();
  const form = e.target;
  const tab = form.dataset.tab;
  const input = form.querySelector("input");
  const box = tab === "population" ? document.getElementById("chat-messages-1") : document.getElementById("chat-messages-2");
  const question = input.value.trim();
  if (!question) return;

  const userBubble = document.createElement("div");
  userBubble.className = "chat-bubble user";
  userBubble.textContent = question;
  box.appendChild(userBubble);
  input.value = "";
  box.scrollTop = box.scrollHeight;

  const botBubble = document.createElement("div");
  botBubble.className = "chat-bubble bot";
  botBubble.textContent = "답변을 준비 중입니다... 🌱";
  box.appendChild(botBubble);

  try {
    console.log(`[CHAT] 질문(${tab}): ${question}`);
    const context =
      tab === "population"
        ? {
            population: state.populationData,
            inputs: {
              birth_year: state.birthYear,
              selected_year: state.selectedYear,
              salary: parseMoney(document.getElementById("paygo-salary-input")?.value) || state.paygoSalary,
            },
          }
        : {
            pension: state.pensionData,
            life: state.lifeData,
            plan: state.planData,
            returns: state.returnsData,
            inputs: {
              birth_year: Number(document.getElementById("pension-birth-year").value),
              current_age: Math.max(18, 2026 - Number(document.getElementById("pension-birth-year").value)),
              start_age: Number(document.getElementById("start-age-input").value),
              retire_age: Number(document.getElementById("retire-age-input").value),
              monthly_salary: parseMoney(document.getElementById("salary-input").value),
              wage_growth_pct: Number(document.getElementById("wage-growth-input").value),
              inflation_rate_pct: Number(document.getElementById("inflation-input").value),
              current_assets: 0,
              monthly_saving: (state.selectedStrategy && state.selectedStrategy.monthlySaving) || 300000,
              target_monthly_living: parseMoney(document.getElementById("desired-living-input")?.value) || 2500000,
              weights: (state.selectedStrategy && state.selectedStrategy.weights) || { deposit: 40, bond: 20, stock: 40 },
              monthly_pension_present: state.pensionData ? state.pensionData.monthly_pension_present : 0,
              crisis: false,
            },
          };

    const history = (state.chatHistory[tab] || []).slice(-6);
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, tab, context, history }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "챗봇 응답 오류");
    botBubble.innerHTML = formatChatHtml(data.answer);
    if (!state.chatHistory[tab]) state.chatHistory[tab] = [];
    state.chatHistory[tab].push({ role: "user", text: question });
    state.chatHistory[tab].push({ role: "model", text: data.answer });
  } catch (err) {
    console.error("[ERROR] 챗봇 오류:", err);
    botBubble.textContent = `안내: ${err.message}`;
  }
  box.scrollTop = box.scrollHeight;
}

async function fetchAssumptions() {
  try {
    const res = await fetch("/api/assumptions");
    const data = await res.json();
    if (data.defaults) {
      const wageEl = document.getElementById("wage-growth-input");
      const infEl = document.getElementById("inflation-input");
      if (wageEl && data.defaults.wage_growth_pct !== undefined) {
        wageEl.value = String(data.defaults.wage_growth_pct);
      }
      if (infEl && data.defaults.inflation_rate_pct !== undefined) {
        infEl.value = String(data.defaults.inflation_rate_pct);
      }
    }
    const tbody = document.getElementById("assumptions-tbody");
    tbody.innerHTML = "";
    data.items.forEach((it) => {
      const tr = document.createElement("tr");
      const badge = it.is_temp
        ? `<span class="badge-temp">임시값</span>`
        : `<span class="badge-real">공식·원자료</span>`;
      tr.innerHTML = `
        <td><strong>${it.name}</strong></td>
        <td>${it.value}</td>
        <td>${it.unit}</td>
        <td>${it.source}</td>
        <td>${it.base_year}</td>
        <td>${badge}</td>
      `;
      tbody.appendChild(tr);
    });
  } catch (err) {
    console.error("[ERROR] 계산 기준 로드 실패:", err);
  }
}

async function fetchCautions() {
  try {
    const res = await fetch("/api/cautions");
    state.baseCautions = await res.json();
    console.log("[INFO] 기본 주의사항 로드 완료:", Object.keys(state.baseCautions));
  } catch (err) {
    console.error("[ERROR] 주의사항 로드 실패:", err);
  }
}

/* ==========================================================================
 * 초기화
 * ========================================================================== */
document.addEventListener("DOMContentLoaded", async () => {
  const hideSplashLoader = () => {
    const loader = document.getElementById("mascot-loader");
    if (loader) loader.classList.add("is-hidden");
  };

  console.log("[PAGE] 내 노후 연금 시뮬레이터 초기화 시작");
  initInfoPopovers();
  bindMoneyInputs();

  const bootstrapAppData = async () => {
    setTimeout(hideSplashLoader, 1500);
    await Promise.all([fetchCautions(), fetchAssumptions()]);
    try {
      await fetchPopulation();
    } finally {
      setTimeout(hideSplashLoader, 450);
    }
  };

  // 탭 버튼
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
  document.getElementById("go-to-tab-2-btn").addEventListener("click", () => {
    switchTab("tab-2");
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  // 탭1: 출생연도 [적용] / 연도 슬라이더
  const birthYearInput = document.getElementById("birth-year-input");
  const birthApplyBtn = document.getElementById("birth-apply-btn");
  const birthDirtyMsg = document.getElementById("birth-dirty-msg");
  const birthErrorMsg = document.getElementById("birth-year-error");

  if (birthYearInput && birthApplyBtn) {
    birthYearInput.addEventListener("input", () => {
      if (birthErrorMsg) {
        birthErrorMsg.hidden = true;
        birthErrorMsg.textContent = "";
      }
      if (birthDirtyMsg) birthDirtyMsg.hidden = false;
      birthApplyBtn.classList.add("dirty");
    });

    birthYearInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        birthApplyBtn.click();
      }
    });

    birthApplyBtn.addEventListener("click", async () => {
      const rawVal = String(birthYearInput.value || "").trim();
      const val = Number(rawVal);
      if (!rawVal || !/^\d+$/.test(rawVal) || val < 1940 || val > 2010) {
        if (birthErrorMsg) {
          birthErrorMsg.textContent = "1940~2010 사이의 올바른 출생연도를 입력해 주세요.";
          birthErrorMsg.hidden = false;
        }
        return;
      }

      if (birthErrorMsg) {
        birthErrorMsg.hidden = true;
        birthErrorMsg.textContent = "";
      }
      if (birthDirtyMsg) birthDirtyMsg.hidden = true;
      birthApplyBtn.classList.remove("dirty");

      const salaryInputEl = document.getElementById("paygo-salary-input");
      if (salaryInputEl) {
        const cleanedSal = String(salaryInputEl.value || "").replace(/,/g, "").trim();
        if (/^\d+$/.test(cleanedSal) && Number(cleanedSal) > 0) {
          state.paygoSalary = Number(cleanedSal);
        }
      }

      state.birthYear = val;
      resetFlowForNewBirthYear(val);
      await fetchPopulation();
      animateSliderToYear(val + 65);
    });
  }

  function resetFlowForNewBirthYear(birthYearVal) {
    state.pensionData = null;
    state.lifeData = null;
    state.planData = null;
    state.crisisEnabled = false;
    state.chatHistory = { population: [], plan: [] };

    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.value = v;
    };
    setVal("pension-birth-year", String(birthYearVal));
    setVal("start-age-input", "27");
    setVal("salary-input", "3,500,000");
    setVal("retire-age-input", "60");
    setVal("desired-living-input", "2,500,000");
    setVal("wage-growth-input", "3.4");
    setVal("inflation-input", "2.0");
    setVal("plan-current-assets", "10,000,000");
    setVal("plan-target-living", "2,500,000");
    setVal("plan-saving-slider", "300000");
    const savingDisp = document.getElementById("plan-saving-display");
    if (savingDisp) savingDisp.textContent = "300,000원";
    setVal("w-deposit", "40");
    setVal("w-bond", "20");
    setVal("w-stock", "40");
    updateWeightValueLabels();
    document.querySelectorAll(".preset-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.d === "40" && b.dataset.b === "20" && b.dataset.s === "40");
    });

    ["pension-result-section", "plan-section", "plan-dirty-bar", "crisis-summary", "crisis-simple-card"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.hidden = true;
    });
    const flip = document.getElementById("pension-flip-card");
    if (flip) flip.classList.remove("flipped");
    const crisisBtn = document.getElementById("crisis-toggle-btn");
    if (crisisBtn) {
      crisisBtn.classList.remove("active");
      crisisBtn.textContent = "📉 은퇴 직후 폭락(-54.5%) 시뮬레이션";
    }

    const chat1 = document.getElementById("chat-messages-1");
    if (chat1) {
      chat1.innerHTML = `<div class="chat-bubble bot">${birthYearVal}년생 기준으로 <strong>포리</strong>와 새롭게 시작할게요! 현재 보고 계신 인구 추계 숫자를 바탕으로 궁금한 점을 쉽게 설명해 드릴게요.</div>`;
    }
    const chat2 = document.getElementById("chat-messages-2");
    if (chat2) {
      chat2.innerHTML = `<div class="chat-bubble bot">${birthYearVal}년생 기준으로 <strong>포리</strong>와 노후 설계를 새로 시작할게요! 먼저 위에서 내 예상 연금을 계산한 뒤 궁금한 점을 물어보세요.</div>`;
    }
  }

  function applySliderYear(yr) {
    state.selectedYear = yr;
    const sliderEl = document.getElementById("pop-year-slider");
    sliderEl.value = yr;
    const pct = ((yr - Number(sliderEl.min || 2005)) / (Number(sliderEl.max || 2072) - Number(sliderEl.min || 2005))) * 100;
    sliderEl.style.setProperty("--range-pct", `${pct.toFixed(1)}%`);
    document.getElementById("slider-year-display").textContent = `${yr}년`;
    if (state.populationData) {
      const item = state.populationData.series.find((s) => s.year === yr);
      if (item) renderShoulderStage(item);
    }
  }

  let sliderAnimId = null;
  function animateSliderToYear(targetYear) {
    if (sliderAnimId) cancelAnimationFrame(sliderAnimId);
    const clamped = Math.max(2005, Math.min(2072, Number(targetYear)));
    const startYear = state.selectedYear;
    if (startYear === clamped) {
      applySliderYear(clamped);
      return;
    }
    const startTime = performance.now();
    const duration = 420;
    function step(now) {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const currentYr = Math.round(startYear + (clamped - startYear) * eased);
      if (currentYr !== state.selectedYear) {
        applySliderYear(currentYr);
      }
      if (progress < 1) {
        sliderAnimId = requestAnimationFrame(step);
      } else {
        applySliderYear(clamped);
        sliderAnimId = null;
      }
    }
    sliderAnimId = requestAnimationFrame(step);
  }

  document.getElementById("pop-year-slider").addEventListener("input", (e) => {
    if (sliderAnimId) cancelAnimationFrame(sliderAnimId);
    applySliderYear(Number(e.target.value));
  });

  document.querySelectorAll("#pop-slider-ticks .tick-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      animateSliderToYear(Number(btn.dataset.year));
    });
  });

  // 탭1 섹션3: 보험료 그래프 월급 입력 및 [적용]
  const paygoSalaryInput = document.getElementById("paygo-salary-input");
  const paygoApplyBtn = document.getElementById("paygo-apply-btn");
  const paygoDirtyMsg = document.getElementById("paygo-dirty-msg");
  const paygoErrorMsg = document.getElementById("paygo-salary-error");

  if (paygoSalaryInput && paygoApplyBtn) {
    paygoSalaryInput.addEventListener("input", () => {
      if (paygoErrorMsg) {
        paygoErrorMsg.hidden = true;
        paygoErrorMsg.textContent = "";
      }
      if (paygoDirtyMsg) paygoDirtyMsg.hidden = false;
      paygoApplyBtn.classList.add("dirty");
    });

    paygoSalaryInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        paygoApplyBtn.click();
      }
    });

    paygoApplyBtn.addEventListener("click", async () => {
      const rawVal = String(paygoSalaryInput.value || "").trim();
      const cleaned = rawVal.replace(/,/g, "");
      if (!rawVal || !/^\d+$/.test(cleaned) || Number(cleaned) <= 0) {
        if (paygoErrorMsg) {
          paygoErrorMsg.textContent = "1원 이상의 올바른 월급 숫자를 입력해 주세요.";
          paygoErrorMsg.hidden = false;
        }
        return;
      }

      if (paygoErrorMsg) {
        paygoErrorMsg.hidden = true;
        paygoErrorMsg.textContent = "";
      }
      if (paygoDirtyMsg) paygoDirtyMsg.hidden = true;
      paygoApplyBtn.classList.remove("dirty");

      state.paygoSalary = Number(cleaned);
      await fetchPopulation({ animatePaygo: true });
    });
  }

  // 탭2: 연금 계산 폼
  document.getElementById("pension-form").addEventListener("submit", handlePensionSubmit);

  // [결과 다시 계산하기] / 위기 토글 등 기존 요소 안전 처리
  const planSavingSlider = document.getElementById("plan-saving-slider");
  if (planSavingSlider) {
    planSavingSlider.addEventListener("input", (e) => {
      document.getElementById("plan-saving-display").textContent = fmtWon(e.target.value);
      updateWeightValueLabels();
      if (!document.getElementById("plan-section").hidden) markPlanDirty();
    });
  }

  const recalcBtn = document.getElementById("recalc-plan-btn");
  if (recalcBtn) {
    recalcBtn.addEventListener("click", async () => {
      await fetchPlan({ animateChange: true });
    });
  }

  const crisisBtn = document.getElementById("crisis-toggle-btn");
  if (crisisBtn) {
    crisisBtn.addEventListener("click", async (e) => {
      state.crisisEnabled = !state.crisisEnabled;
      e.currentTarget.classList.toggle("active", state.crisisEnabled);
      e.currentTarget.textContent = state.crisisEnabled
        ? "📉 폭락 시뮬레이션 숨기기"
        : "📉 은퇴 직후 폭락(-54.5%) 시뮬레이션";
      showMascotToast("포리가 폭락·TDF 시나리오를 계산하고 있어요!");
      try {
        await fetchPlan();
      } finally {
        hideMascotToast();
      }
    });
  }

  let customWeightTimer = null;
  document.querySelectorAll(".weight-slider").forEach((slider) => {
    slider.addEventListener("input", (e) => {
      balanceWeightSliders(e.target.dataset.asset);
      state.customReturnOverride = null;
      const weights = getWeightsFromUi();
      const { neededMonthly } = updateCustomStrategyMetrics(weights, null);
      state.selectedStrategy = {
        id: "custom",
        weights,
        monthlySaving: neededMonthly,
      };
      document.querySelectorAll(".strategy-card").forEach((c) => c.classList.remove("active"));
      clearTimeout(customWeightTimer);
      customWeightTimer = setTimeout(() => {
        if (!document.getElementById("plan-section")?.hidden) {
          fetchPlan();
        }
      }, 220);
    });
  });

  const customReturnInput = document.getElementById("custom-return-input");
  const customReturnResetBtn = document.getElementById("custom-return-reset-btn");
  if (customReturnInput) {
    customReturnInput.addEventListener("input", () => {
      const val = Number(customReturnInput.value);
      if (!Number.isFinite(val) || val < 0) return;
      state.customReturnOverride = val;
      const weights = getWeightsFromUi();
      const { neededMonthly } = updateCustomStrategyMetrics(weights, val);
      state.selectedStrategy = {
        id: "custom",
        weights,
        monthlySaving: neededMonthly,
      };
      document.querySelectorAll(".strategy-card").forEach((c) => c.classList.remove("active"));
      clearTimeout(customWeightTimer);
      customWeightTimer = setTimeout(() => {
        if (!document.getElementById("plan-section")?.hidden) {
          fetchPlan();
        }
      }, 240);
    });
  }
  if (customReturnResetBtn) {
    customReturnResetBtn.addEventListener("click", () => {
      state.customReturnOverride = null;
      const weights = getWeightsFromUi();
      const { neededMonthly } = updateCustomStrategyMetrics(weights, null);
      state.selectedStrategy = {
        id: "custom",
        weights,
        monthlySaving: neededMonthly,
      };
      if (!document.getElementById("plan-section")?.hidden) {
        fetchPlan();
      }
    });
  }

  // 챗봇 폼
  document.getElementById("chat-form-1").addEventListener("submit", handleChatSubmit);
  document.getElementById("chat-form-2").addEventListener("submit", handleChatSubmit);

  document.querySelectorAll(".chip-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.target;
      const input = document.getElementById(`chat-input-${target}`);
      const form = document.getElementById(`chat-form-${target}`);
      if (input && form) {
        input.value = btn.dataset.q || "";
        form.requestSubmit();
      }
    });
  });

  // 첫 화면(탭1) 초기 데이터 로드
  const syncRangeFill = (el) => {
    const min = Number(el.min || 0);
    const max = Number(el.max || 100);
    const val = Number(el.value || 0);
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    el.style.setProperty("--range-pct", `${pct.toFixed(1)}%`);
  };
  document.querySelectorAll('input[type="range"]').forEach((slider) => {
    syncRangeFill(slider);
    slider.addEventListener("input", () => syncRangeFill(slider));
  });
  // 슬라이더 바로가기/비중 자동조절 시에도 트랙 채움 동기화
  const observerRangeSync = () => document.querySelectorAll('input[type="range"]').forEach(syncRangeFill);
  document.querySelectorAll("#pop-slider-ticks .tick-btn, .weight-slider").forEach((el) => {
    el.addEventListener("click", () => setTimeout(observerRangeSync, 30));
    el.addEventListener("input", observerRangeSync);
  });

  const pinOverlay = document.getElementById("pin-lock-overlay");
  const pinForm = document.getElementById("pin-form");
  const pinInput = document.getElementById("pin-input");
  const pinError = document.getElementById("pin-error-msg");
  const lockNowBtn = document.getElementById("lock-now-btn");

  if (lockNowBtn && pinOverlay) {
    lockNowBtn.addEventListener("click", async () => {
      try {
        await fetch("/api/logout", { method: "POST" });
      } catch (_err) {
        // ignore network errors on logout
      }
      if (pinInput) pinInput.value = "";
      if (pinError) pinError.hidden = true;
      pinOverlay.hidden = false;
      if (pinInput) pinInput.focus();
    });
  }

  if (pinOverlay && !pinOverlay.hidden && pinForm) {
    if (pinInput) pinInput.focus();
    pinForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const pin = (pinInput ? pinInput.value : "").trim();
      if (pinError) pinError.hidden = true;
      try {
        const res = await fetch("/api/auth", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pin }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          if (pinError) {
            pinError.textContent = data.error || "비밀번호가 올바르지 않습니다.";
            pinError.hidden = false;
          }
          if (pinInput) {
            pinInput.value = "";
            pinInput.focus();
          }
          return;
        }
        pinOverlay.hidden = true;
        const loader = document.getElementById("mascot-loader");
        if (loader) {
          loader.hidden = false;
          loader.classList.remove("is-hidden");
        }
        await bootstrapAppData();
      } catch (_err) {
        if (pinError) {
          pinError.textContent = "잠시 후 다시 시도해 주세요.";
          pinError.hidden = false;
        }
      }
    });
  } else {
    await bootstrapAppData();
  }
});

function showMascotToast(text = "포리가 열심히 계산하고 있어요!") {
  const toast = document.getElementById("mascot-toast");
  const label = document.getElementById("mascot-toast-text");
  if (label) label.textContent = text;
  if (toast) toast.hidden = false;
}

function hideMascotToast() {
  const toast = document.getElementById("mascot-toast");
  if (toast) toast.hidden = true;
}
