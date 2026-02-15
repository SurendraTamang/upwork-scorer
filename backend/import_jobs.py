"""
One-time script: reads jobs.csv, computes P25/median/P75 benchmarks
per skill category and budget type, writes benchmarks.json.

Usage: python import_jobs.py /path/to/jobs.csv
"""

import csv
import json
import re
import statistics
import sys
from collections import defaultdict
from pathlib import Path

SKILL_TO_CATEGORY = {
    "python": "programming", "javascript": "programming", "typescript": "programming",
    "java": "programming", "c++": "programming", "c#": "programming", "go": "programming",
    "rust": "programming", "ruby": "programming", "php": "programming", "swift": "programming",
    "kotlin": "programming", "scala": "programming", "r": "programming",
    ".net framework": "programming", ".net core": "programming", "node.js": "programming",
    "react": "web-dev", "angular": "web-dev", "vue.js": "web-dev", "next.js": "web-dev",
    "html": "web-dev", "css": "web-dev", "html5": "web-dev", "css3": "web-dev",
    "tailwind css": "web-dev", "bootstrap": "web-dev", "sass": "web-dev",
    "wordpress": "web-dev", "shopify": "web-dev", "webflow": "web-dev",
    "wix": "web-dev", "squarespace": "web-dev", "drupal": "web-dev",
    "django": "web-dev", "flask": "web-dev", "ruby on rails": "web-dev",
    "laravel": "web-dev", "express.js": "web-dev",
    "react native": "mobile", "flutter": "mobile", "ios": "mobile",
    "android": "mobile", "swiftui": "mobile", "kotlin multiplatform": "mobile",
    "figma": "design", "adobe photoshop": "design", "adobe illustrator": "design",
    "sketch": "design", "ui design": "design", "ux design": "design",
    "graphic design": "design", "logo design": "design", "web design": "design",
    "brand identity": "design", "adobe xd": "design", "canva": "design",
    "content writing": "writing", "copywriting": "writing", "blog writing": "writing",
    "article writing": "writing", "creative writing": "writing", "technical writing": "writing",
    "seo writing": "writing", "ghostwriting": "writing", "editing": "writing",
    "proofreading": "writing", "grant writing": "writing",
    "seo": "marketing", "google ads": "marketing", "facebook ads": "marketing",
    "social media marketing": "marketing", "email marketing": "marketing",
    "digital marketing": "marketing", "ppc": "marketing", "content marketing": "marketing",
    "marketing strategy": "marketing", "instagram": "marketing",
    "data analysis": "data", "data science": "data", "machine learning": "data",
    "deep learning": "data", "nlp": "data", "natural language processing": "data",
    "tensorflow": "data", "pytorch": "data", "pandas": "data", "sql": "data",
    "tableau": "data", "power bi": "data", "excel": "data", "data visualization": "data",
    "data entry": "data-entry", "web scraping": "data-entry", "data mining": "data-entry",
    "virtual assistant": "admin", "administrative support": "admin",
    "customer service": "admin", "email management": "admin",
    "project management": "admin", "bookkeeping": "admin",
    "aws": "devops", "azure": "devops", "google cloud": "devops", "docker": "devops",
    "kubernetes": "devops", "terraform": "devops", "ci/cd": "devops", "linux": "devops",
    "video editing": "video", "video production": "video", "animation": "video",
    "after effects": "video", "premiere pro": "video", "motion graphics": "video",
    "3d animation": "video", "2d animation": "video",
    "translation": "translation", "spanish": "translation", "french": "translation",
    "german": "translation", "chinese": "translation", "japanese": "translation",
    "blockchain": "blockchain", "solidity": "blockchain", "smart contract": "blockchain",
    "web3": "blockchain", "ethereum": "blockchain", "nft": "blockchain",
}


def parse_budget(budget_str):
    if not budget_str or budget_str == "Not specified":
        return None
    match = re.search(r"\$?([\d,]+(?:\.\d+)?)", budget_str.replace(",", ""))
    if match:
        val = float(match.group(1))
        if 1 < val < 1_000_000:
            return val
    return None


def classify_skills(skills_raw):
    try:
        import ast
        skills = ast.literal_eval(skills_raw)
    except Exception:
        return "general"

    for skill in skills:
        normalized = skill.strip().lower()
        if normalized in SKILL_TO_CATEGORY:
            return SKILL_TO_CATEGORY[normalized]
    return "general"


def compute_percentiles(values):
    if len(values) < 5:
        return None
    values.sort()
    q = statistics.quantiles(values, n=4)
    return {
        "p25": round(q[0], 2),
        "median": round(statistics.median(values), 2),
        "p75": round(q[2], 2),
        "count": len(values),
    }


def main():
    csv_path = sys.argv[1] if len(sys.argv) > 1 else "../new_ideas/jobs.csv"
    csv_path = Path(csv_path)
    if not csv_path.exists():
        csv_path = Path(__file__).parent.parent.parent / "new_ideas" / "jobs.csv"

    if not csv_path.exists():
        print(f"CSV not found at {csv_path}")
        sys.exit(1)

    print(f"Reading {csv_path}...")
    csv.field_size_limit(sys.maxsize)

    fixed_by_category = defaultdict(list)
    hourly_min_by_category = defaultdict(list)
    hourly_max_by_category = defaultdict(list)
    total = 0

    with open(csv_path, "r", encoding="utf-8", errors="replace") as f:
        reader = csv.DictReader(f)
        for row in reader:
            total += 1
            category = classify_skills(row.get("skills", ""))
            budget_type = row.get("budget_type", "")

            if budget_type in ("fixed", "Fixed-price"):
                val = parse_budget(row.get("budget", ""))
                if val:
                    fixed_by_category[category].append(val)

            hr_min = row.get("hourly_rate_min", "")
            hr_max = row.get("hourly_rate_max", "")
            if hr_min:
                try:
                    v = float(hr_min)
                    if 1 <= v <= 500:
                        hourly_min_by_category[category].append(v)
                except ValueError:
                    pass
            if hr_max:
                try:
                    v = float(hr_max)
                    if 1 <= v <= 500:
                        hourly_max_by_category[category].append(v)
                except ValueError:
                    pass

            if total % 500000 == 0:
                print(f"  Processed {total:,} rows...")

    print(f"Total rows: {total:,}")

    benchmarks = {"meta": {"total_jobs_analyzed": total}, "fixed": {}, "hourly": {}}

    all_categories = set(fixed_by_category) | set(hourly_min_by_category)
    for cat in sorted(all_categories):
        fp = compute_percentiles(fixed_by_category.get(cat, []))
        if fp:
            benchmarks["fixed"][cat] = fp

        mins = hourly_min_by_category.get(cat, [])
        maxs = hourly_max_by_category.get(cat, [])
        if len(mins) >= 5 and len(maxs) >= 5:
            hp_min = compute_percentiles(mins)
            hp_max = compute_percentiles(maxs)
            benchmarks["hourly"][cat] = {
                "min_rate": hp_min,
                "max_rate": hp_max,
                "count": len(mins),
            }

    out_path = Path(__file__).parent / "benchmarks.json"
    with open(out_path, "w") as f:
        json.dump(benchmarks, f, indent=2)

    print(f"\nWrote {out_path}")
    print(f"Fixed-price categories: {len(benchmarks['fixed'])}")
    print(f"Hourly categories: {len(benchmarks['hourly'])}")
    for cat in sorted(benchmarks["fixed"]):
        b = benchmarks["fixed"][cat]
        print(f"  {cat}: P25=${b['p25']}, median=${b['median']}, P75=${b['p75']} ({b['count']} jobs)")


if __name__ == "__main__":
    main()
