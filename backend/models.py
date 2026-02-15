from pydantic import BaseModel, EmailStr
from typing import Optional


class ClientInfo(BaseModel):
    totalSpent: Optional[str] = None
    hires: Optional[str] = None
    memberSince: Optional[str] = None
    country: Optional[str] = None


class ProposalInfo(BaseModel):
    proposals: Optional[str] = None
    last_viewed_by_client: Optional[str] = None
    hires: Optional[str] = None
    interviewing: Optional[str] = None
    invites_sent: Optional[str] = None
    unanswered_invites: Optional[str] = None


class JobData(BaseModel):
    title: Optional[str] = None
    budget: Optional[str] = None
    budget_type: Optional[str] = None
    hourly_rate_min: Optional[float] = None
    hourly_rate_max: Optional[float] = None
    experience_level: Optional[str] = None
    skills: Optional[list[str]] = None
    client_info: Optional[ClientInfo] = None
    proposal_info: Optional[ProposalInfo] = None
    url: Optional[str] = None


class SubScore(BaseModel):
    name: str
    score: float
    weight: float
    weighted: float
    details: str


class ScoreResponse(BaseModel):
    total_score: int
    grade: str
    grade_color: str
    sub_scores: list[SubScore]
    summary: str


class WaitlistRequest(BaseModel):
    email: str


class WaitlistResponse(BaseModel):
    success: bool
    message: str
