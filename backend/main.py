from contextlib import asynccontextmanager

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from .database import init_db, add_to_waitlist, log_score, check_rate_limit
from .models import JobData, ScoreResponse, WaitlistRequest, WaitlistResponse
from .scorer import score_job


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    yield


app = FastAPI(title="Upwork Job Scorer", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def health():
    return {"status": "ok", "version": "1.0.0"}


@app.post("/api/score", response_model=ScoreResponse)
async def score_endpoint(
    job: JobData,
    x_extension_id: str = Header(default="anonymous"),
):
    allowed, remaining = await check_rate_limit(x_extension_id)
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail="Daily limit reached. Upgrade for unlimited scores.",
        )

    result = score_job(job)
    await log_score(x_extension_id, job.url or "", result["total_score"], result["grade"])

    return ScoreResponse(
        total_score=result["total_score"],
        grade=result["grade"],
        grade_color=result["grade_color"],
        sub_scores=result["sub_scores"],
        summary=result["summary"],
    )


@app.post("/api/waitlist", response_model=WaitlistResponse)
async def waitlist_endpoint(req: WaitlistRequest):
    added = await add_to_waitlist(req.email)
    if added:
        return WaitlistResponse(success=True, message="You're on the list!")
    return WaitlistResponse(success=True, message="You're already on the list!")
