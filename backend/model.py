from typing import Literal

from pydantic import BaseModel


class StartInterviewRequest(BaseModel):
    name: str
    subject: str
    difficulty: str
    action: Literal["start", "answer"]
    isStarted: Literal["yes", "no"]
    question: str | None = None


class EndInterviewRequest(BaseModel):
    isStarted: Literal["no"]