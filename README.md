# Upwork Job Scorer

Chrome extension + FastAPI backend that scores Upwork jobs 0-100 using data from 180K+ analyzed jobs.

## Quick Start

### Backend
```bash
cd backend
pip install -r requirements.txt
uvicorn backend.main:app --reload  # run from project root
```

### Extension
1. Go to `chrome://extensions`
2. Enable Developer Mode
3. Load unpacked → select `extension/` folder
4. Navigate to any Upwork job page

### Landing Page
Open `landing/index.html` in a browser.

## Scoring Algorithm

| Sub-Score | Weight | What It Measures |
|-----------|--------|------------------|
| Client Quality | 30% | Total spend, hires, account age |
| Budget Fairness | 25% | Budget vs market rates (from 180K jobs) |
| Competition | 20% | Proposal count, existing hires, invites |
| Client Activity | 15% | Last viewed, interviewing count |
| Red Flags | 10% | New account, lowball budget, stale listing |

Grades: A (80+), B (65-79), C (50-64), D (35-49), F (<35)

## API

- `POST /api/score` — Score a job (5/day free)
- `POST /api/waitlist` — Join waitlist
- `GET /api/health` — Health check
