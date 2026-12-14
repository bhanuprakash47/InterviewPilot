from typing import Literal

from pydantic import BaseModel, Field


class StartInterviewRequest(BaseModel):
    name: str
    subject: str
    difficulty: str
    action: Literal["start", "answer"]
    isStarted: Literal["yes", "no"]
    question: str | None = None
    time_taken_seconds: int | None = Field(default=None, ge=0)


class EndInterviewRequest(BaseModel):
    isStarted: Literal["no"]


class SpeechRequest(BaseModel):
    text: str = Field(min_length=1, max_length=5000)


class FeedBackRequest(BaseModel):
    isEnded: bool


class InterviewResponse(BaseModel):
    ai_response: str


class FeedbackResponse(BaseModel):
    status: Literal["feedback"]
    ai_feedback: str