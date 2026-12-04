import os
import math
import logging
from pathlib import Path
from typing import Dict, Any, List, Optional

import pandas as pd
import requests
from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request

try:
    import google.generativeai as genai
except ImportError:
    genai = None

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

DATA_FILE = BASE_DIR / "data" / "주요_인구지표_성비_인구성장률_인구구조_부양비_등____전국_20261201162830_2.xlsx"

app = Flask(__name__)

NPS_API_KEY = os.getenv("NPS_API_KEY", "").strip()
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()

CURRENT_YEAR = 2026


def _is_valid_key(val: str) -> bool:
    return bool(val) and not val.startswith("your_")


def load_kosis_data() -> Dict[str, Any]:
    """KOSIS 인구지표 엑셀 파일을 파싱해 연도별 시계열 딕셔너리로 반환."""
    if not DATA_FILE.exists():
        raise FileNotFoundError(f"KOSIS 데이터 파일을 찾을 수 없습니다: {DATA_FILE}")

    df = pd.read_excel(DATA_FILE, sheet_name=0, header=0)
    year_cols = [str(c) for c in df.columns if str(c).isdigit()]
    years = [int(y) for y in year_cols]

    indicator_map = {
        "총인구(명)": "total_pop",
        "인구(명): 0-14세": "pop_0_14",
        "인구(명): 15-64세": "pop_15_64",
        "인구(명): 65세 이상": "pop_65_plus",
        "- 구성비(%): 0-14세": "ratio_0_14",
        "- 구성비(%): 15-64세": "ratio_15_64",
        "- 구성비(%): 65세 이상": "ratio_65_plus",
        "총부양비": "total_dependency",
        "유소년부양비": "youth_dependency",
        "노년부양비": "old_age_dependency",
        "노령화지수": "aging_index",
        "중위연령(세)": "median_age",
    }

    series: Dict[str, List[float]] = {}
    for _, row in df.iterrows():
        label = str(row.iloc[1]).strip()
        if label in indicator_map:
            key = indicator_map[label]
            vals = [round(float(row[str(y)]), 2) for y in years]
            series[key] = vals

    # 제5차 국민연금 재정계산(2023 공표) 기반 2022~2072 추계 보간 데이터 (단위: 조원)
    nps_fund_trillion = []
    nps_balance_trillion = []
    for y in years:
        if y <= 2025:
            fund = 890 + (y - 2022) * 95
            bal = 35 + (y - 2022) * 4
        elif y <= 2041:
            t = (y - 2025) / (2041 - 2025)
            fund = 1175 + 580 * math.sin(t * math.pi / 2)
            bal = 47 * (1 - t) - 5 * t
        elif y <= 2055:
            t = (y - 2041) / (2055 - 2041)
            fund = max(0.0, 1755 * (1 - t ** 1.35))
            bal = -10 - 160 * t
        else:
            fund = 0.0
            bal = -170 - (y - 2055) * 8.5

        nps_fund_trillion.append(round(fund, 1))
        nps_balance_trillion.append(round(bal, 1))

    by_year = {}
    for i, y in enumerate(years):
        by_year[y] = {
            "year": y,
            "total_pop": series["total_pop"][i],
            "pop_15_64": series["pop_15_64"][i],
            "pop_65_plus": series["pop_65_plus"][i],
            "ratio_15_64": series["ratio_15_64"][i],
            "ratio_65_plus": series["ratio_65_plus"][i],
            "old_age_dependency": series["old_age_dependency"][i],
            "total_dependency": series["total_dependency"][i],
            "aging_index": series["aging_index"][i],
            "median_age": series["median_age"][i],
            "nps_fund_trillion": nps_fund_trillion[i],
            "nps_balance_trillion": nps_balance_trillion[i],
        }

    return {
        "years": years,
        "series": {
            **series,
            "nps_fund_trillion": nps_fund_trillion,
            "nps_balance_trillion": nps_balance_trillion,
        },
        "by_year": by_year,
    }


KOSIS_DATA = load_kosis_data()


def fetch_nps_api_reference(monthly_income_manwon: float) -> Optional[Dict[str, Any]]:
    """공공데이터포털 국민연금 API 연동 시도 (키가 유효할 때만 호출)."""
    if not _is_valid_key(NPS_API_KEY):
        return None
    try:
        url = "https://apis.data.go.kr/B552015/NpsBplcInfoInqireService/getBassInfoSearch"
        params = {
            "serviceKey": NPS_API_KEY,
            "pageNo": 1,
            "numOfRows": 1,
            "dataType": "JSON",
        }
        resp = requests.get(url, params=params, timeout=3)
        if resp.status_code == 200:
            return {"source": "data.go.kr", "status": "connected"}
    except Exception as exc:
        logger.warning("국민연금 API 조회 실패 (시뮬레이션 모델로 대체): %s", exc)
    return None


TIMING_MULTIPLIERS = {
    "early": 0.70,     # 5년 조기수령: 연 6% × 5년 = -30%
    "normal": 1.00,    # 정상수령
    "deferred": 1.36,  # 5년 연기수령: 연 7.2% × 5년 = +36%
}


def calculate_nps_monthly(
    age: int,
    retire_age: int,
    monthly_income_manwon: float,
    shock_scenario: bool = False,
    receipt_timing: str = "normal",
) -> float:
    """한국 국민연금 급여 산식 기반 예상 월 수령액(만원) 추정."""
    start_age = max(22, min(age, 27))
    contribution_years = max(10, min(40, retire_age - start_age))

    a_val = 298.0
    b_val = min(max(monthly_income_manwon, 100.0), 617.0)

    replacement_factor = 0.365 if shock_scenario else 0.415
    base_pension = 1.2 * (a_val + b_val) * 0.5 * replacement_factor * (contribution_years / 40.0)

    if shock_scenario:
        # 인구위기 반영: 수급 개시 연령 68세 연장 및 조기수령 감액 반영
        age_adj = 1.0 + (retire_age - 68) * 0.025
    else:
        age_adj = 1.0 + (retire_age - 65) * 0.06
    age_adj = max(0.70, min(1.36, age_adj))

    timing_mult = TIMING_MULTIPLIERS.get(receipt_timing, 1.00)
    return round(max(20.0, base_pension * age_adj * timing_mult), 1)


def build_prescription(
    age: int,
    retire_age: int,
    monthly_saving: float,
    desired_expense: float,
    nps_monthly: float,
    personal_monthly: float,
    total_monthly: float,
    retire_dep: float,
    retire_year: int,
) -> Dict[str, Any]:
    """사용자 맞춤 노후 처방전 생성."""
    gap = round(total_monthly - desired_expense, 1)
    achievement = round(min(150.0, (total_monthly / max(desired_expense, 1.0)) * 100), 1)

    if retire_dep < 45:
        burden_level = "light"
        burden_label = "여유로운 새싹기"
    elif retire_dep < 70:
        burden_level = "moderate"
        burden_label = "묵직한 성장기"
    elif retire_dep < 95:
        burden_level = "heavy"
        burden_label = "고부담 주의보"
    else:
        burden_level = "extreme"
        burden_label = "초고부담 경보"

    workers_per_elder = round(100.0 / max(retire_dep, 1.0), 2)

    years_to_retire = max(1, retire_age - age)
    r_month = 0.045 / 12
    months_save = years_to_retire * 12
    fv_factor = ((1 + r_month) ** months_save - 1) / r_month
    if gap < 0:
        needed_lump_sum = abs(gap) * 210.0
        extra_monthly_needed = round(needed_lump_sum / max(fv_factor, 1.0), 1)
        status_badge = "처방 필요" if achievement >= 70 else "긴급 보완"
        summary = (
            f"{retire_year}년 은퇴 시 노년부양비는 {retire_dep:.1f}명(청년 {workers_per_elder}명이 어르신 1명 부양)으로 "
            f"공적연금만으로는 월 {abs(gap):,.0f}만원이 부족해요."
        )
    else:
        extra_monthly_needed = 0.0
        status_badge = "탄탄한 노후"
        summary = (
            f"축하해요! {retire_year}년 노년부양비 {retire_dep:.1f}명 시대에도 "
            f"목표 생활비보다 월 {gap:,.0f}만원 여유 있는 노후가 예상됩니다."
        )

    tips = [
        {
            "icon": "sprout",
            "title": "월 적금액 리밸런싱",
            "desc": (
                f"매달 {extra_monthly_needed:,.0f}만원을 연금저축·IRP에 추가 납입하면 목표 생활비 100%를 채울 수 있어요."
                if gap < 0
                else f"현재 월 {monthly_saving:,.0f}만원 적립 페이스가 아주 훌륭해요! 세액공제 한도(연 900만원)를 우선 채워보세요."
            ),
        },
        {
            "icon": "tree",
            "title": "국민연금 수령 전략",
            "desc": (
                f"은퇴 시점({retire_year}년) 국민연금 예상액은 월 {nps_monthly:,.0f}만원입니다. "
                "수령 시기를 1년 늦출 때마다 연금액이 연 7.2%씩 늘어나 물가 방어에 유리해요."
            ),
        },
        {
            "icon": "coin",
            "title": "인구구조 변화 대비",
            "desc": (
                f"2026년 노년부양비 {KOSIS_DATA['by_year'][2026]['old_age_dependency']}명 → "
                f"{retire_year}년 {retire_dep:.1f}명으로 급증하므로, 개인 자산의 배당·인컴 비중을 점진적으로 높이세요."
            ),
        },
    ]

    return {
        "gap_monthly": gap,
        "achievement_rate": achievement,
        "burden_level": burden_level,
        "burden_label": burden_label,
        "workers_per_elder": workers_per_elder,
        "extra_monthly_needed": extra_monthly_needed,
        "status_badge": status_badge,
        "summary": summary,
        "tips": tips,
    }


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/calculate", methods=["POST"])
def api_calculate():
    data = request.get_json(silent=True) or {}
    age = int(data.get("age", 32))
    retire_age = int(data.get("retire_age", 65))
    monthly_saving = float(data.get("monthly_saving", 50))
    desired_expense = float(data.get("desired_expense", 250))
    monthly_income = float(data.get("monthly_income", 350))
    shock_scenario = bool(data.get("shock_scenario", False))
    receipt_timing = str(data.get("receipt_timing", "normal")).strip().lower()
    if receipt_timing not in TIMING_MULTIPLIERS:
        receipt_timing = "normal"

    age = max(20, min(64, age))
    retire_age = max(age + 1, min(75, retire_age))
    monthly_saving = max(0.0, min(1000.0, monthly_saving))
    desired_expense = max(50.0, min(1000.0, desired_expense))

    nps_api_info = fetch_nps_api_reference(monthly_income)

    retire_year = min(2072, max(2026, CURRENT_YEAR + (retire_age - age)))
    current_kosis = KOSIS_DATA["by_year"][CURRENT_YEAR]
    retire_kosis = KOSIS_DATA["by_year"][retire_year]

    nps_baseline = calculate_nps_monthly(age, retire_age, monthly_income, shock_scenario=False, receipt_timing="normal")
    nps_shock = calculate_nps_monthly(age, retire_age, monthly_income, shock_scenario=True, receipt_timing="normal")
    nps_normal_active = nps_shock if shock_scenario else nps_baseline
    nps_monthly = calculate_nps_monthly(
        age, retire_age, monthly_income, shock_scenario=shock_scenario, receipt_timing=receipt_timing
    )
    shock_diff = round(nps_shock - nps_baseline, 1)
    timing_diff = round(nps_monthly - nps_normal_active, 1)

    years_to_retire = max(1, retire_age - age)
    r_month = 0.045 / 12
    months_save = years_to_retire * 12
    saving_factor = ((1 + r_month) ** months_save - 1) / r_month
    accumulated_lump_sum = monthly_saving * saving_factor

    r_draw = 0.035 / 12
    n_draw = 300
    draw_factor = (r_draw * (1 + r_draw) ** n_draw) / ((1 + r_draw) ** n_draw - 1)
    if accumulated_lump_sum > 0:
        personal_monthly = round(accumulated_lump_sum * draw_factor, 1)
    else:
        personal_monthly = 0.0

    # 국민연금 감소분(shock_diff)을 개인연금으로 메우기 위해 필요한 월 추가 적립액
    monthly_per_1manwon_saved = saving_factor * draw_factor
    extra_saving_for_shock = (
        round(abs(shock_diff) / monthly_per_1manwon_saved, 1)
        if monthly_per_1manwon_saved > 0
        else 0.0
    )

    total_monthly = round(nps_monthly + personal_monthly, 1)

    prescription = build_prescription(
        age=age,
        retire_age=retire_age,
        monthly_saving=monthly_saving,
        desired_expense=desired_expense,
        nps_monthly=nps_monthly,
        personal_monthly=personal_monthly,
        total_monthly=total_monthly,
        retire_dep=retire_kosis["old_age_dependency"],
        retire_year=retire_year,
    )
    if shock_scenario:
        prescription["summary"] = (
            f"[인구위기 개혁 반영] 국민연금이 월 {nps_baseline:.0f}만 → {nps_monthly:.0f}만원({shock_diff:+.0f}만원)으로 줄어듭니다. "
            + prescription["summary"]
        )

    return jsonify(
        {
            "inputs": {
                "age": age,
                "retire_age": retire_age,
                "monthly_saving": monthly_saving,
                "desired_expense": desired_expense,
                "monthly_income": monthly_income,
                "shock_scenario": shock_scenario,
                "receipt_timing": receipt_timing,
            },
            "timeline": {
                "current_year": CURRENT_YEAR,
                "retire_year": retire_year,
                "years_to_retire": years_to_retire,
            },
            "kosis": {
                "current": current_kosis,
                "retire": retire_kosis,
            },
            "pension": {
                "nps_monthly": nps_monthly,
                "nps_baseline_monthly": nps_baseline,
                "nps_shock_monthly": nps_shock,
                "nps_normal_active": nps_normal_active,
                "shock_diff": shock_diff,
                "timing_diff": timing_diff,
                "extra_saving_for_shock": extra_saving_for_shock,
                "personal_monthly": personal_monthly,
                "total_monthly": total_monthly,
                "accumulated_lump_sum": round(accumulated_lump_sum, 0),
                "nps_source": nps_api_info["source"] if nps_api_info else "simulation_model",
            },
            "prescription": prescription,
        }
    )


@app.route("/api/demographic-data", methods=["GET"])
def api_demographic_data():
    years = KOSIS_DATA["years"]
    s = KOSIS_DATA["series"]

    dep_series = pd.Series(s["old_age_dependency"])
    bal_series = pd.Series(s["nps_balance_trillion"])

    corr_dep_bal = round(float(dep_series.corr(bal_series)), 3)
    corr_working_fund = round(float(pd.Series(s["pop_15_64"]).corr(bal_series)), 3)

    milestones = [
        {"year": 2026, "label": "현재 (노년부양비 31.3명)"},
        {"year": 2041, "label": "기금 정점 (1,755조원)"},
        {"year": 2055, "label": "기금 소진 예상"},
        {"year": 2067, "label": "노년부양비 100명 돌파"},
    ]

    return jsonify(
        {
            "years": years,
            "series": s,
            "correlations": {
                "old_age_dep_vs_nps_balance": corr_dep_bal,
                "working_pop_vs_nps_balance": corr_working_fund,
            },
            "milestones": milestones,
            "highlights": {
                "dep_2026": KOSIS_DATA["by_year"][2026]["old_age_dependency"],
                "dep_2050": KOSIS_DATA["by_year"][2050]["old_age_dependency"],
                "dep_2072": KOSIS_DATA["by_year"][2072]["old_age_dependency"],
                "working_2026_m": round(KOSIS_DATA["by_year"][2026]["pop_15_64"] / 10000, 1),
                "working_2072_m": round(KOSIS_DATA["by_year"][2072]["pop_15_64"] / 10000, 1),
                "elder_2026_m": round(KOSIS_DATA["by_year"][2026]["pop_65_plus"] / 10000, 1),
                "elder_2072_m": round(KOSIS_DATA["by_year"][2072]["pop_65_plus"] / 10000, 1),
            },
        }
    )


def _fallback_chat_response(question: str) -> str:
    """GEMINI_API_KEY가 없거나 API 호출이 실패할 때 질문 유형별로 신뢰할 수 있는 답변 제공."""
    q = question.lower().replace(" ", "")
    d26 = KOSIS_DATA["by_year"][2026]
    d41 = KOSIS_DATA["by_year"][2041]
    d55 = KOSIS_DATA["by_year"][2055]
    d72 = KOSIS_DATA["by_year"][2072]

    if any(k in q for k in ("못받", "받을수", "받지못", "소진", "고갈", "기금", "재정", "사라지", "없어지", "망하", "파산", "지급보장", "20살", "20대", "30대")):
        return (
            "🏦 **결론부터 말씀드리면, 2055년에 기금이 소진되더라도 국민연금을 '아예 못 받는 것'은 아닙니다.**\n\n"
            "- **기금 추이:** 제5차 재정계산 기준, 국민연금 기금은 2041년 약 **1,755조원**으로 정점을 찍은 뒤 수급자 증가로 **2055년경 소진**될 것으로 추계됩니다.\n"
            "- **소진 이후 지급 방식:** 기금이 소진되면 적립금 대신 그해 걷은 보험료와 국고 지원으로 연금을 주는 **'부과방식'**으로 전환되어 연금 지급 자체는 유지됩니다(독일·프랑스 등 주요 선진국도 부과방식 운영).\n"
            "- **왜 걱정이 나올까?** 2055년엔 노년부양비가 `{d55['old_age_dependency']}명`까지 올라가, 미래 세대의 **보험료율 인상**이나 **연금개혁** 부담이 커질 수 있습니다.\n\n"
            "💡 **2030 세대 현실 전략:** 국민연금(기본 안전망)을 유지하되, **연금저축·IRP·ISA** 등 개인 자산을 함께 쌓아 노후 소득원을 분산해 두는 것이 가장 안전합니다."
        )
    if any(k in q for k in ("국민연금이뭐", "국민연금이란", "국민연금뭐", "연금이뭐", "왜내", "의무가입", "가입대상")):
        return (
            "🏦 **국민연금**은 국가가 운영하는 대표적인 **공적 사회보험 제도**입니다.\n\n"
            "- **핵심 목적:** 소득이 있을 때 매달 보험료를 납부했다가, 나이가 들어 은퇴하거나 장애·사망 등 소득 활동이 어려워졌을 때 매달 연금을 받아 기본적인 생활을 유지하도록 돕습니다.\n"
            "- **가입 대상:** 만 18세 이상 60세 미만 대한민국 국민은 원칙적으로 가입 대상이며, 직장가입자(회사와 근로자가 절반씩 부담)와 지역가입자로 나뉩니다.\n"
            "- **장점:** 물가상승률에 맞춰 연금액이 매년 조정되고, 사망 시까지 평생 지급됩니다.\n\n"
            "💡 최소 가입기간(10년)을 채우면 노령연금을 받을 수 있고, 탭 1 계산기에서 예상 수령액을 시뮬레이션해 볼 수 있어요!"
        )
    if any(k in q for k in ("보험료", "얼마내", "몇퍼센트", "소득대체율", "납부액")):
        return (
            "💳 **국민연금 보험료율과 소득대체율**\n\n"
            "- **보험료율(현행 9%):** 기준소득월액의 **9%**를 납부합니다. 직장가입자는 **본인 4.5% + 회사 4.5%**를 나누어 부담하고, 지역가입자는 본인이 9%를 부담합니다.\n"
            "- **소득대체율:** 생애 평균 소득 대비 노후에 받는 연금 비율로, 40년 가입 기준 점진적으로 조정되어 왔습니다.\n\n"
            "💡 정확한 내 월 납부액과 예상 수령액은 **탭 1 연금 계산기**에 나이와 소득/적립액을 입력해 바로 비교해 볼 수 있습니다."
        )
    if any(k in q for k in ("몇살", "수령나이", "수급연령", "언제받", "조기수령", "연기연금", "추납", "최소가입", "10년")):
        return (
            "📅 **국민연금 수령 나이 및 활용 전략**\n\n"
            "- **수령 시작 나이:** 출생연도에 따라 만 60세~65세로 다르며, **1969년 이후 출생자는 만 65세**부터 받습니다.\n"
            "- **최소 가입기간:** **10년(120개월)** 이상 납부해야 매달 노령연금을 받을 수 있습니다(10년 미만이면 반환일시금 수령 또는 임의계속가입·추납 활용).\n"
            "- **조기노령연금 vs 연기연금:** 최대 5년 일찍 받으면 연 6%씩 감액되고, 최대 5년 늦춰 받으면 연 7.2%씩 증액됩니다.\n"
            "- **추납(추후납부):** 과거 소득이 없어 내지 못한 기간을 나중에 채워 가입기간과 수령액을 늘릴 수 있습니다."
        )
    if any(k in q for k in ("얼마받", "수령액", "예상연금", "계산")):
        return (
            "🧮 **국민연금 예상 수령액 확인 방법**\n\n"
            "- 국민연금 수령액은 **가입기간(납부 개월 수)**과 **가입 기간 중 평균 소득**에 비례해 결정됩니다.\n"
            "- 정확한 개인별 조회는 **국민연금공단(1355)** 또는 '내 곁에 국민연금' 앱에서 확인할 수 있고, 이 웹앱의 **탭 1 계산기**에서도 나이와 적립액을 넣어 노후 자금을 바로 시뮬레이션해 볼 수 있습니다."
        )
    if any(k in q for k in ("유족", "장애", "사망", "반환일시금", "크레딧", "군대", "출산", "실업")):
        return (
            "🛡️ **국민연금의 추가 보장 및 크레딧 제도**\n\n"
            "- **유족연금·장애연금:** 노령연금 외에도 가입 중 질병·사고로 장애가 생기거나 사망했을 때 본인 또는 유족에게 연금이 지급됩니다.\n"
            "- **반환일시금:** 만 60세 도달 시 가입기간이 10년 미만이면 납부한 보험료에 이자를 더해 일시금으로 돌려받을 수 있습니다(또는 임의계속가입으로 10년 채우기 가능).\n"
            "- **가입기간 추가 산입(크레딧):** 군 복무, 출산, 실업 기간에 대해 일정 가입기간을 추가로 인정해 주는 제도가 있습니다."
        )
    if any(k in q for k in ("irp", "연금저축", "isa", "세액공제", "개인연금", "노후준비", "노후대비", "전략", "은퇴")):
        return (
            "💰 **개인연금(연금저축·IRP) 활용 핵심**\n\n"
            "- **세액공제 혜택:** 연금저축(연 최대 600만 원)과 IRP를 합산해 **연 최대 900만 원**까지 세액공제(총급여에 따라 13.2%~16.5%)를 받을 수 있습니다.\n"
            "- **국민연금과의 역할 분담:** 국민연금이 기본 생활비(물가 연동·평생 지급)를 담당한다면, 연금저축·IRP는 **부족한 노후 생활비를 채우는 2층·3층 연금** 역할을 합니다.\n\n"
            "💡 탭 1 시뮬레이터에서 월 적립액과 기대수익률을 조절해 복리 효과를 확인해 보세요!"
        )
    if any(k in q for k in ("부양비", "어르신", "청년", "몇명")):
        return (
            f"📊 **통계청(KOSIS) 장래인구추계**에 따르면 노년부양비(생산연령인구 100명당 65세 이상 인구)는 가파르게 상승해요.\n\n"
            f"- **2026년:** `{d26['old_age_dependency']}명` (청년 약 3.2명이 어르신 1명 부양)\n"
            f"- **2041년(기금 정점):** `{d41['old_age_dependency']}명`\n"
            f"- **2055년(기금 소진 예상):** `{d55['old_age_dependency']}명`\n"
            f"- **2072년:** `{d72['old_age_dependency']}명` (청년 1명보다 어르신이 더 많아짐!)\n\n"
            "💡 이 때문에 미래 세대의 부양 부담을 덜려면 개인연금(연금저축·IRP)을 통한 **스스로 노후 준비**가 꼭 필요해요."
        )
    if any(k in q for k in ("생산", "인구", "고령", "비중", "중위연령", "저출산")):
        return (
            f"👥 **대한민국 인구구조 변화 (KOSIS 데이터)**\n\n"
            f"- **생산연령인구(15~64세):** 2026년 `{d26['pop_15_64']/10000:,.0f}만명({d26['ratio_15_64']}%)` → "
            f"2072년 `{d72['pop_15_64']/10000:,.0f}만명({d72['ratio_15_64']}%)`로 절반 이하 감소\n"
            f"- **고령인구(65세 이상):** 2026년 `{d26['pop_65_plus']/10000:,.0f}만명({d26['ratio_65_plus']}%)` → "
            f"2072년 `{d72['pop_65_plus']/10000:,.0f}만명({d72['ratio_65_plus']}%)`로 급증\n\n"
            f"중위연령 역시 2026년 `{d26['median_age']}세`에서 2072년 `{d72['median_age']}세`로 높아집니다."
        )
    return (
        "🌱 **국민연금·노후 준비 핵심 가이드**\n\n"
        "- **국민연금 기본:** 만 18~60세 가입, 최소 10년 납부 시 1969년 이후 출생자 기준 **만 65세부터 평생 수령**(물가 연동)합니다.\n"
        "- **재정 전망:** 2055년 기금 소진 예상 이후에도 부과방식으로 전환되어 연금은 지급되지만, 노년부양비 상승(2026년 `31.3명` → 2055년 `82.1명`)으로 개인 노후 대비가 중요합니다.\n"
        "- **개인 대비:** **연금저축·IRP 세액공제(연 최대 900만 원)**를 함께 활용하면 노후 소득을 안정적으로 보완할 수 있습니다.\n\n"
        "💡 더 구체적인 질문(예: `수령 나이`, `기금 소진`, `연금저축/IRP`, `보험료율`)을 입력해 주시면 자세히 설명해 드릴게요!"
    )


def _call_gemini_rest(
    question: str,
    history: List[Dict[str, Any]],
    user_context: Optional[Dict[str, Any]] = None,
) -> Optional[Dict[str, str]]:
    """Gemini REST API를 직접 호출해 서버리스(Vercel) 환경에서도 빠르게 응답."""
    if not _is_valid_key(GEMINI_API_KEY):
        return None

    contents = []
    for turn in history[-6:]:
        if not isinstance(turn, dict):
            continue
        role = "model" if turn.get("role") == "assistant" else "user"
        text = str(turn.get("content", "")).strip()
        if text:
            contents.append({"role": role, "parts": [{"text": text}]})
    contents.append({"role": "user", "parts": [{"text": question}]})

    payload = {
        "systemInstruction": {"parts": [{"text": _build_chat_system_instruction(user_context)}]},
        "contents": contents,
        "generationConfig": {"temperature": 0.4, "maxOutputTokens": 900},
    }

    preferred = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
    candidates = [preferred] + [m for m in ("gemini-3.5-flash-lite", "gemini-2.5-flash-lite") if m != preferred]

    for model_name in candidates:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent?key={GEMINI_API_KEY}"
        try:
            resp = requests.post(url, json=payload, timeout=15)
            if resp.status_code != 200:
                logger.warning("Gemini REST 오류(%s): %s %s", model_name, resp.status_code, resp.text[:200])
                continue
            body = resp.json()
            parts = body.get("candidates", [{}])[0].get("content", {}).get("parts", [])
            answer = "".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
            if answer:
                return {"answer": answer, "mode": "gemini", "model": model_name}
        except Exception as exc:
            logger.warning("Gemini REST 호출 예외(%s): %s", model_name, exc)
    return None


def _format_user_context_block(user_context: Optional[Dict[str, Any]]) -> str:
    if not isinstance(user_context, dict) or not user_context:
        return ""
    age = user_context.get("age")
    retire_age = user_context.get("retire_age")
    retire_year = user_context.get("retire_year")
    income = user_context.get("monthly_income")
    saving = user_context.get("monthly_saving")
    desired = user_context.get("desired_expense")
    nps = user_context.get("nps_monthly")
    personal = user_context.get("personal_monthly")
    total = user_context.get("total_monthly")
    gap = user_context.get("gap_monthly")
    dep = user_context.get("retire_dep")
    shock = "인구위기 개혁 반영" if user_context.get("shock_scenario") else "현행 제도 유지"
    timing_map = {"early": "60세 조기수령(-30%)", "normal": "65세 정상수령", "deferred": "70세 연기수령(+36%)"}
    timing = timing_map.get(str(user_context.get("receipt_timing", "normal")), "65세 정상수령")

    return (
        "\n\n[현재 사용자의 탭 1 시뮬레이션 입력·결과 (맞춤 코칭용)]\n"
        f"- 현재 나이: {age}세 / 은퇴 희망: {retire_age}세({retire_year}년, 은퇴 시 노년부양비 {dep}명)\n"
        f"- 월 평균 소득: {income}만원 / 월 개인 적립액: {saving}만원 / 노후 희망 생활비: {desired}만원\n"
        f"- 적용 조건: {shock}, {timing}\n"
        f"- 예상 월 노후소득: 총 {total}만원 (국민연금 {nps}만원 + 개인연금 {personal}만원)\n"
        f"- 목표 대비 과부족: {gap:+.1f}만원"
        if isinstance(gap, (int, float))
        else ""
    )


def _build_chat_system_instruction(user_context: Optional[Dict[str, Any]] = None) -> str:
    d26 = KOSIS_DATA["by_year"][2026]
    d50 = KOSIS_DATA["by_year"][2050]
    d72 = KOSIS_DATA["by_year"][2072]
    user_block = _format_user_context_block(user_context)
    return (
        "너는 친절하고 정확하며 이해하기 쉽게 설명하는 대한민국 국민연금·노후재무·인구구조 전문 AI 코치야.\n\n"
        "[답변 원칙]\n"
        "1. 사용자의 질문 의도에 직접적으로 답해라. '국민연금이 뭐야?' 같은 기초 개념 질문에는 핵심 정의, 가입 대상, 장단점 등 기초부터 명확하고 쉽게 설명해라.\n"
        "2. 아래 [현재 사용자의 탭 1 시뮬레이션 입력·결과]가 있고 사용자가 자신의 상황, 은퇴 시점, 부족액, 수령 전략 등을 물으면 반드시 사용자의 실제 수치(나이, 은퇴연도, 예상 국민연금·개인연금, 부족/여유액)를 직접 인용해 맞춤형 코칭을 제공해라.\n"
        "3. 질문과 관련이 있을 때만 아래 통계청(KOSIS) 장래인구추계 및 재정추계 수치를 자연스럽게 근거로 인용해라.\n"
        "4. 가독성을 위해 핵심 요약 -> 구체적 설명(불릿 포인트, **중요 키워드** 강조) -> 실용적인 한 줄 팁 순서로 정리해라.\n"
        "5. 개인별 정확한 가입 이력 조회가 필요한 경우에는 국민연금공단(1355)을 안내해라.\n\n"
        "[참고용 통계 데이터 (통계청 KOSIS 장래인구추계 & 제5차 국민연금 재정계산)]\n"
        f"- 2026년: 총인구 {d26['total_pop']:,.0f}명, 15~64세 {d26['pop_15_64']:,.0f}명({d26['ratio_15_64']}%), "
        f"65세 이상 {d26['pop_65_plus']:,.0f}명({d26['ratio_65_plus']}%), 노년부양비 {d26['old_age_dependency']}명\n"
        f"- 2050년: 15~64세 {d50['pop_15_64']:,.0f}명({d50['ratio_15_64']}%), "
        f"65세 이상 {d50['pop_65_plus']:,.0f}명({d50['ratio_65_plus']}%), 노년부양비 {d50['old_age_dependency']}명\n"
        f"- 2072년: 15~64세 {d72['pop_15_64']:,.0f}명({d72['ratio_15_64']}%), "
        f"65세 이상 {d72['pop_65_plus']:,.0f}명({d72['ratio_65_plus']}%), 노년부양비 {d72['old_age_dependency']}명\n"
        "- 국민연금 재정추계: 2041년 기금 정점 약 1,755조원, 2055년 기금 소진 예상(소진 후에도 부과방식으로 지급 유지)."
        f"{user_block}"
    )


@app.route("/api/chat", methods=["POST"])
def api_chat():
    data = request.get_json(silent=True) or {}
    question = str(data.get("question", "")).strip()
    history = data.get("history") or []
    user_context = data.get("user_context") or None
    if not question:
        return jsonify({"error": "질문을 입력해 주세요."}), 400

    gemini_result = _call_gemini_rest(question, history, user_context)
    if gemini_result is not None:
        return jsonify(gemini_result)

    return jsonify({"answer": _fallback_chat_response(question), "mode": "data_smart"})


if __name__ == "__main__":
    port = int(os.getenv("PORT", 5050))
    debug = os.getenv("FLASK_DEBUG", "True").lower() == "true"
    app.run(host="0.0.0.0", port=port, debug=debug)
