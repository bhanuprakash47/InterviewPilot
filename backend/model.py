from typing import Literal

from pydantic import BaseModel, Field


class StartInterviewRequest(BaseModel):
    username: str = Field(min_length=1, max_length=120)
    role: str = Field(min_length=1, max_length=120)
    difficulty: str = Field(min_length=1, max_length=50)
    email: str = Field(min_length=3, max_length=254)


class StartInterviewResponse(BaseModel):
    is_started: bool
    thread_id: str


class ContinueInterviewRequest(BaseModel):
    threadId: str = Field(min_length=1, max_length=128)
    userMessage: str = Field(min_length=1, max_length=10000)
    time_taken_seconds: int | None = Field(default=None, ge=0)


class ContinueInterviewResponse(BaseModel):
    response_text: str
    time: int = Field(ge=1)
    is_ended: bool


class InterviewTurnOutput(BaseModel):
    time: int = Field(ge=1)
    isEnded: bool
    response: str = Field(min_length=1)


class SpeechRequest(BaseModel):
    text: str = Field(min_length=1, max_length=5000)


class EndInterviewRequest(BaseModel):
    threadId: str = Field(min_length=1, max_length=128)


class EndInterviewResponse(BaseModel):
    status: Literal["ended"]
    thread_id: str


class FeedBackRequest(BaseModel):
    threadId: str = Field(min_length=1, max_length=128)


class FeedbackResponse(BaseModel):
    status: Literal["feedback"]
    ai_feedback: str
