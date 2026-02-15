import json
import re
from pathlib import Path
from .models import JobData, SubScore

BENCHMARKS_PATH = Path(__file__).parent / "benchmarks.json"
_benchmarks = None


def load_benchmarks():
    global _benchmarks
    if _benchmarks is None:
        with open(BENCHMARKS_PATH) as f:
            _benchmarks = json.load(f)
    return _benchmarks


def parse_money(text: str) -> float:
    if not text:
        return 0
    text = text.replace(",", "")
    match = re.search(r"\$?([\d.]+)\s*K", text, re.IGNORECASE)
    if match:
        return float(match.group(1)) * 1000
    match = re.search(r"\$?([\d.]+)\s*M", text, re.IGNORECASE)
    if match:
        return float(match.group(1)) * 1_000_000
    match = re.search(r"\$?([\d.]+)", text)
    if match:
        return float(match.group(1))
    return 0


def parse_int(text: str) -> int:
    if not text:
        return 0
    match = re.search(r"(\d+)", text.replace(",", ""))
    return int(match.group(1)) if match else 0


def parse_years_since(member_since: str) -> int:
    if not member_since:
        return 0
    match = re.search(r"(\w+ \d+,?\s*\d{4})", member_since)
    if match:
        from datetime import datetime
        try:
            dt = datetime.strptime(match.group(1).replace(",", ""), "%b %d %Y")
            return max(0, (datetime.now() - dt).days // 365)
        except ValueError:
            pass
    return 0


def classify_skills(skills: list[str]) -> str:
    from .import_jobs import SKILL_TO_CATEGORY
    for skill in (skills or []):
        normalized = skill.strip().lower()
        if normalized in SKILL_TO_CATEGORY:
            return SKILL_TO_CATEGORY[normalized]
    return "general"


def score_client_quality(job: JobData) -> SubScore:
    score = 0
    details_parts = []
    ci = job.client_info

    if ci:
        total_spent = parse_money(ci.totalSpent or "")
        if total_spent >= 50000:
            score += 33
            details_parts.append(f"${total_spent:,.0f} spent (excellent)")
        elif total_spent >= 10000:
            score += 25
            details_parts.append(f"${total_spent:,.0f} spent (good)")
        elif total_spent >= 1000:
            score += 15
            details_parts.append(f"${total_spent:,.0f} spent (moderate)")
        elif total_spent > 0:
            score += 5
            details_parts.append(f"${total_spent:,.0f} spent (low)")
        else:
            details_parts.append("No spending history")

        hires_count = parse_int(ci.hires or "")
        if hires_count >= 50:
            score += 33
            details_parts.append(f"{hires_count} hires (excellent)")
        elif hires_count >= 20:
            score += 25
            details_parts.append(f"{hires_count} hires (good)")
        elif hires_count >= 5:
            score += 15
            details_parts.append(f"{hires_count} hires (moderate)")
        elif hires_count > 0:
            score += 5
            details_parts.append(f"{hires_count} hires (few)")
        else:
            details_parts.append("No hire history")

        years = parse_years_since(ci.memberSince or "")
        if years >= 5:
            score += 34
            details_parts.append(f"{years}yr member (established)")
        elif years >= 3:
            score += 25
            details_parts.append(f"{years}yr member (solid)")
        elif years >= 1:
            score += 15
            details_parts.append(f"{years}yr member (newer)")
        else:
            score += 5
            details_parts.append("New account")
    else:
        details_parts.append("No client info available")

    return SubScore(
        name="Client Quality",
        score=min(score, 100),
        weight=0.30,
        weighted=round(min(score, 100) * 0.30, 2),
        details="; ".join(details_parts),
    )


def score_budget_fairness(job: JobData) -> SubScore:
    benchmarks = load_benchmarks()
    category = classify_skills(job.skills)
    details_parts = []
    score = 50  # default if no budget info

    budget_val = parse_money(job.budget or "")
    bt = (job.budget_type or "").lower()

    if bt in ("fixed", "fixed-price") and budget_val > 0:
        bench = benchmarks["fixed"].get(category, benchmarks["fixed"].get("general", {}))
        if bench:
            p25, median, p75 = bench["p25"], bench["median"], bench["p75"]
            if budget_val >= p75:
                score = 95
            elif budget_val >= median:
                score = 60 + 35 * (budget_val - median) / max(p75 - median, 1)
            elif budget_val >= p25:
                score = 30 + 30 * (budget_val - p25) / max(median - p25, 1)
            else:
                score = max(5, 30 * budget_val / max(p25, 1))
            details_parts.append(
                f"${budget_val:,.0f} fixed vs {category} market (P25=${p25}, med=${median}, P75=${p75})"
            )
        else:
            details_parts.append(f"${budget_val:,.0f} fixed (no benchmark for {category})")
    elif job.hourly_rate_min or job.hourly_rate_max:
        bench = benchmarks["hourly"].get(category, benchmarks["hourly"].get("general", {}))
        if bench and "max_rate" in bench:
            rate = job.hourly_rate_max or job.hourly_rate_min or 0
            p25 = bench["max_rate"]["p25"]
            median = bench["max_rate"]["median"]
            p75 = bench["max_rate"]["p75"]
            if rate >= p75:
                score = 95
            elif rate >= median:
                score = 60 + 35 * (rate - median) / max(p75 - median, 1)
            elif rate >= p25:
                score = 30 + 30 * (rate - p25) / max(median - p25, 1)
            else:
                score = max(5, 30 * rate / max(p25, 1))
            details_parts.append(f"${rate}/hr vs market (P25=${p25}, med=${median}, P75=${p75})")
        else:
            rate = job.hourly_rate_max or job.hourly_rate_min or 0
            details_parts.append(f"${rate}/hr (no benchmark)")
    else:
        details_parts.append("No budget specified")

    score = max(0, min(100, score))
    return SubScore(
        name="Budget Fairness",
        score=round(score, 1),
        weight=0.25,
        weighted=round(score * 0.25, 2),
        details="; ".join(details_parts) if details_parts else "Unable to assess",
    )


def score_competition(job: JobData) -> SubScore:
    score = 50
    details_parts = []
    pi = job.proposal_info

    if pi:
        proposals_text = (pi.proposals or "").lower()
        if "less than 5" in proposals_text or proposals_text in ("0", "1", "2", "3", "4"):
            score = 95
            details_parts.append("Very few proposals")
        elif "5 to 10" in proposals_text:
            score = 80
            details_parts.append("5-10 proposals")
        elif "10 to 15" in proposals_text:
            score = 65
            details_parts.append("10-15 proposals")
        elif "15 to 20" in proposals_text:
            score = 50
            details_parts.append("15-20 proposals")
        elif "20 to 50" in proposals_text:
            score = 30
            details_parts.append("20-50 proposals")
        elif "50" in proposals_text:
            score = 10
            details_parts.append("50+ proposals (very competitive)")
        else:
            details_parts.append("Unknown proposal count")

        hires = parse_int(pi.hires or "")
        if hires > 0:
            score -= 15
            details_parts.append(f"Already hired {hires}")

        invites = parse_int(pi.invites_sent or "")
        if invites > 0:
            score += 10
            details_parts.append(f"{invites} invites sent (good sign)")
    else:
        details_parts.append("No proposal info")

    score = max(0, min(100, score))
    return SubScore(
        name="Competition",
        score=round(score, 1),
        weight=0.20,
        weighted=round(score * 0.20, 2),
        details="; ".join(details_parts),
    )


def score_client_activity(job: JobData) -> SubScore:
    score = 30
    details_parts = []
    pi = job.proposal_info

    if pi:
        last_viewed = (pi.last_viewed_by_client or "").lower()
        if "hour" in last_viewed or "minute" in last_viewed or "just now" in last_viewed:
            score += 60
            details_parts.append("Viewed recently")
        elif "yesterday" in last_viewed or "1 day" in last_viewed:
            score += 50
            details_parts.append("Viewed yesterday")
        elif "day" in last_viewed:
            days = parse_int(last_viewed)
            if days <= 3:
                score += 40
                details_parts.append(f"Viewed {days} days ago")
            elif days <= 7:
                score += 25
                details_parts.append(f"Viewed {days} days ago")
            else:
                score += 10
                details_parts.append(f"Viewed {days} days ago (stale)")
        elif "week" in last_viewed:
            weeks = parse_int(last_viewed)
            if weeks <= 1:
                score += 20
                details_parts.append("Viewed last week")
            else:
                score += 5
                details_parts.append(f"Viewed {weeks} weeks ago (stale)")
        elif last_viewed:
            details_parts.append(f"Last viewed: {last_viewed}")
        else:
            details_parts.append("No viewing info")

        interviewing = parse_int(pi.interviewing or "")
        if interviewing >= 3:
            score += 40
            details_parts.append(f"Interviewing {interviewing} (actively hiring)")
        elif interviewing >= 1:
            score += 25
            details_parts.append(f"Interviewing {interviewing}")
        else:
            details_parts.append("Not interviewing yet")
    else:
        details_parts.append("No activity info")

    score = max(0, min(100, score))
    return SubScore(
        name="Client Activity",
        score=round(score, 1),
        weight=0.15,
        weighted=round(score * 0.15, 2),
        details="; ".join(details_parts),
    )


def score_red_flags(job: JobData) -> SubScore:
    score = 100
    details_parts = []
    ci = job.client_info
    pi = job.proposal_info

    if ci:
        total_spent = parse_money(ci.totalSpent or "")
        years = parse_years_since(ci.memberSince or "")
        if years < 1 and total_spent == 0:
            score -= 25
            details_parts.append("New account with zero spend")

    budget_val = parse_money(job.budget or "")
    if budget_val > 0:
        benchmarks = load_benchmarks()
        category = classify_skills(job.skills)
        bench = benchmarks["fixed"].get(category, benchmarks["fixed"].get("general", {}))
        if bench and budget_val < bench.get("p25", 0):
            score -= 15
            details_parts.append("Budget below market P25")

    if pi:
        proposals_text = (pi.proposals or "").lower()
        if "50" in proposals_text and "to" not in proposals_text:
            score -= 15
            details_parts.append("50+ proposals")

        last_viewed = (pi.last_viewed_by_client or "").lower()
        if "week" in last_viewed:
            weeks = parse_int(last_viewed)
            if weeks >= 3:
                score -= 15
                details_parts.append(f"Stale listing ({weeks} weeks)")
        elif "month" in last_viewed:
            score -= 15
            details_parts.append("Stale listing (months)")

    if not details_parts:
        details_parts.append("No red flags detected")

    score = max(0, min(100, score))
    return SubScore(
        name="Red Flags",
        score=round(score, 1),
        weight=0.10,
        weighted=round(score * 0.10, 2),
        details="; ".join(details_parts),
    )


def get_grade(score: int) -> tuple[str, str]:
    if score >= 80:
        return "A", "#14a800"
    elif score >= 65:
        return "B", "#14a800"
    elif score >= 50:
        return "C", "#f5a623"
    elif score >= 35:
        return "D", "#f5a623"
    else:
        return "F", "#e34234"


def score_job(job: JobData) -> dict:
    sub_scores = [
        score_client_quality(job),
        score_budget_fairness(job),
        score_competition(job),
        score_client_activity(job),
        score_red_flags(job),
    ]

    total = sum(s.weighted for s in sub_scores)
    total = max(0, min(100, round(total)))
    grade, grade_color = get_grade(total)

    grade_labels = {"A": "Excellent opportunity", "B": "Good opportunity",
                    "C": "Average opportunity", "D": "Below average", "F": "Poor opportunity"}
    summary = grade_labels.get(grade, "")

    return {
        "total_score": total,
        "grade": grade,
        "grade_color": grade_color,
        "sub_scores": [s.model_dump() for s in sub_scores],
        "summary": summary,
    }
