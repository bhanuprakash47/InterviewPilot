from fastapi import FastAPI, HTTPException
from pathlib import Path
from dotenv import load_dotenv
from langchain.chat_models import init_chat_model
from langchain_core.exceptions import ModelRateLimitError
from langgraph.checkpoint.memory import InMemorySaver
from langchain.agents import create_agent
from fastapi.responses import StreamingResponse
import os
import httpx
from fastapi.middleware.cors import CORSMiddleware

try:
    from .model import EndInterviewRequest, StartInterviewRequest
except ImportError:
    from model import EndInterviewRequest, StartInterviewRequest



load_dotenv(Path(__file__).with_name(".env"))
app=FastAPI(title="Interview Assistant")


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)




GEMINI_API_KEY=os.getenv("GEMINI_API_KEY")
MURF_API_KEY=os.getenv("MURF_API_KEY")
MURF_STREAM_URL = "https://in.api.murf.ai/v1/speech/stream"

model=init_chat_model(
    "google_genai:gemini-3.5-flash-lite",
    api_key=GEMINI_API_KEY
)

question_prompt = (
    "You are Priya, a professional mock interviewer. Interview the candidate "
    "for the stated role and difficulty. Greet them and ask one question at a "
    "time. After each answer, give brief, constructive feedback and ask the "
    "next relevant question. For coding roles, request code when appropriate; "
    "the candidate can type it. Politely redirect off-topic replies. Keep "
    "responses concise and natural to speak aloud."
)

checkpointer=InMemorySaver()

agent = create_agent(
    model,
    tools=[],
    checkpointer=checkpointer,
    system_prompt=question_prompt,  
)
question_number=10
thread_id="erkmass"

async def stream_murf_audio(text: str) -> StreamingResponse:
    payload = {
        "text": text,
        "voiceId": "priya",
        "model": "falcon-2.1",
        "locale": "en-US",
        "format": "WAV",
        "sampleRate": 24000,
    }
    headers = {
        "api-key": MURF_API_KEY,
        "Content-Type": "application/json",
    }

    client = httpx.AsyncClient(timeout=60.0)
    request = client.build_request(
        "POST",
        MURF_STREAM_URL,
        headers=headers,
        json=payload,
    )
    try:
        response = await client.send(request, stream=True)
        response.raise_for_status()
    except httpx.HTTPStatusError as exc:
        await exc.response.aclose()
        await client.aclose()
        if exc.response.status_code == 429:
            retry_after = exc.response.headers.get("Retry-After")
            raise HTTPException(
                status_code=429,
                detail="Speech service rate limit reached. Please try again shortly.",
                headers={"Retry-After": retry_after} if retry_after else None,
            ) from exc
        raise HTTPException(
            status_code=502,
            detail="The speech service could not process the request.",
        ) from exc
    except httpx.RequestError as exc:
        await client.aclose()
        raise HTTPException(
            status_code=502,
            detail="Could not connect to the speech service.",
        ) from exc

    async def audio_chunks():
        try:
            async for chunk in response.aiter_bytes(chunk_size=4096):
                if chunk:
                    yield chunk
        finally:
            await response.aclose()
            await client.aclose()

    return StreamingResponse(audio_chunks(), media_type="audio/wav")

@app.get("/health")
async def health_check():
    return {"status":"ok"}

@app.post("/start-interview")
async def start_interview(req: StartInterviewRequest):
    global agent, checkpointer

    if req.isStarted != "yes":
        raise HTTPException(
            status_code=400,
            detail='isStarted must be "yes" when starting or answering an interview.',
        )

    if req.action == "answer" and (
        req.question is None or not req.question.strip()
    ):
        raise HTTPException(
            status_code=422,
            detail="A non-empty question answer is required for the answer action.",
        )

    if req.action == "start":
        checkpointer = InMemorySaver()
        agent = create_agent(
            model,
            tools=[],
            checkpointer=checkpointer,
            system_prompt=question_prompt,
        )

    config = {"configurable": {"thread_id": thread_id}}

    interview_context = (
        f"Candidate name: {req.name}. "
        f"Interview subject or role: {req.subject}. "
        f"Difficulty: {req.difficulty}."
    )
    if req.action == "start":
        user_message = (
            f"{interview_context} Begin the interview now. Greet the candidate "
            "by name and ask the first interview question."
        )
    else:
        user_message = (
            f"{interview_context} The candidate's answer is: {req.question}"
        )

    try:
        response = await agent.ainvoke(
            {
                "messages": [
                    {"role": "user", "content": user_message},
                ]
            },
            config=config,
        )
    except ModelRateLimitError as exc:
        raise HTTPException(
            status_code=429,
            detail="The AI service is rate limited. Please wait a moment and try again.",
        ) from exc
    ai_response = response["messages"][-1].text

    return await stream_murf_audio(ai_response)


@app.post("/end-interview")
async def end_interview(req: EndInterviewRequest):
    global agent, checkpointer

    if req.isStarted != "no":
        raise HTTPException(
            status_code=400,
            detail='isStarted must be "no" when ending an interview.',
        )

    checkpointer = InMemorySaver()
    agent = create_agent(
        model,
        tools=[],
        checkpointer=checkpointer,
        system_prompt=question_prompt,
    )
    return {"status": "ended", "isStarted": "no"}


