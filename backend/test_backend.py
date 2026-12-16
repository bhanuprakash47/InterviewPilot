import types
import unittest
import uuid
from typing import Any
from unittest.mock import AsyncMock, patch

import httpx
from langchain_core.exceptions import ModelRateLimitError
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage

try:
    from . import main as backend_main
    from .model import InterviewTurnOutput
except ImportError:
    import main as backend_main
    from model import InterviewTurnOutput


class FakeInterviewStore:
    """In-memory replacement for async PostgreSQL interview CRUD helpers."""

    def __init__(self) -> None:
        self.rows: dict[str, dict[str, Any]] = {}
        self.mark_in_progress_calls: list[str] = []
        self.complete_calls: list[tuple[str, list[dict[str, str]]]] = []
        self.save_feedback_calls: list[tuple[str, str]] = []

    async def create_interview(
        self,
        pool: Any,
        thread_id: str,
        username: str,
        email: str,
        role: str,
        difficulty: str,
    ) -> None:
        self.rows[thread_id] = {
            "thread_id": thread_id,
            "username": username,
            "email": email,
            "role": role,
            "difficulty": difficulty,
            "status": "started",
            "transcript": None,
            "feedback": None,
        }

    async def get_interview(
        self,
        pool: Any,
        thread_id: str,
    ) -> dict[str, Any] | None:
        row = self.rows.get(thread_id)
        return dict(row) if row is not None else None

    async def mark_interview_in_progress(
        self,
        pool: Any,
        thread_id: str,
    ) -> None:
        self.mark_in_progress_calls.append(thread_id)
        if thread_id in self.rows:
            self.rows[thread_id]["status"] = "in_progress"

    async def complete_interview(
        self,
        pool: Any,
        thread_id: str,
        transcript: list[dict[str, str]],
    ) -> None:
        self.complete_calls.append((thread_id, transcript))
        if thread_id in self.rows:
            self.rows[thread_id]["status"] = "completed"
            self.rows[thread_id]["transcript"] = transcript

    async def save_feedback(
        self,
        pool: Any,
        thread_id: str,
        feedback: str,
    ) -> None:
        self.save_feedback_calls.append((thread_id, feedback))
        if thread_id in self.rows:
            self.rows[thread_id]["feedback"] = feedback


class FakeAgent:
    """Controllable fake LangGraph agent for /continue and /end-interview tests."""

    def __init__(self) -> None:
        self.ainvoke_calls: list[tuple[dict[str, Any], dict[str, Any]]] = []
        self.aget_state_calls: list[dict[str, Any]] = []
        self.invoke_handler: Any = None
        self.state_by_thread: dict[str, list[Any]] = {}

    async def ainvoke(
        self,
        payload: dict[str, Any],
        config: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        cfg = config or {}
        self.ainvoke_calls.append((payload, cfg))
        if callable(self.invoke_handler):
            result = self.invoke_handler(payload, cfg)
            if isinstance(result, Exception):
                raise result
            return result
        return {
            "structured_response": InterviewTurnOutput(
                time=90,
                isEnded=False,
                response="Default mock question.",
            )
        }

    async def aget_state(self, config: dict[str, Any]) -> Any:
        self.aget_state_calls.append(config)
        thread_id = config["configurable"]["thread_id"]
        messages = self.state_by_thread.get(thread_id, [])
        return types.SimpleNamespace(values={"messages": messages})


class FakeStreamResponse:
    """Fake streaming HTTP response from Murf AI."""

    def __init__(
        self,
        chunks: list[bytes],
        status_code: int = 200,
        headers: dict[str, str] | None = None,
    ) -> None:
        self._chunks = chunks
        self.status_code = status_code
        self.headers = headers or {}
        self.closed = False

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            req = httpx.Request("POST", backend_main.MURF_STREAM_URL)
            resp = httpx.Response(
                self.status_code,
                headers=self.headers,
                request=req,
            )
            raise httpx.HTTPStatusError("Murf error", request=req, response=resp)

    async def aiter_bytes(self, chunk_size: int = 4096):
        for chunk in self._chunks:
            yield chunk

    async def aclose(self) -> None:
        self.closed = True


class FakeHttpxAsyncClient:
    """Fake httpx.AsyncClient capturing outgoing Murf payloads."""

    def __init__(self, response: FakeStreamResponse, captured: list[dict[str, Any]]) -> None:
        self._response = response
        self._captured = captured
        self.closed = False

    def build_request(
        self,
        method: str,
        url: str,
        headers: dict[str, str] | None = None,
        json: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        req = {
            "method": method,
            "url": url,
            "headers": headers or {},
            "json": json or {},
        }
        self._captured.append(req)
        return req

    async def send(self, request: dict[str, Any], stream: bool = False) -> FakeStreamResponse:
        return self._response

    async def aclose(self) -> None:
        self.closed = True


class BackendApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.store = FakeInterviewStore()
        self.fake_agent = FakeAgent()
        self.fake_model = object()
        self.fake_pool = object()

        backend_main.app.state.pool = self.fake_pool
        backend_main.app.state.agent = self.fake_agent
        backend_main.app.state.model = self.fake_model
        backend_main.app.state.murf_api_key = "test-murf-key"

        self.patchers = [
            patch.object(backend_main, "create_interview", side_effect=self.store.create_interview),
            patch.object(backend_main, "get_interview", side_effect=self.store.get_interview),
            patch.object(
                backend_main,
                "mark_interview_in_progress",
                side_effect=self.store.mark_interview_in_progress,
            ),
            patch.object(
                backend_main,
                "complete_interview",
                side_effect=self.store.complete_interview,
            ),
            patch.object(backend_main, "save_feedback", side_effect=self.store.save_feedback),
        ]
        for p in self.patchers:
            p.start()

        self.client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=backend_main.app),
            base_url="http://testserver",
        )

    async def asyncTearDown(self) -> None:
        await self.client.aclose()
        for p in reversed(self.patchers):
            p.stop()

    async def _create_started_interview(self) -> str:
        resp = await self.client.post(
            "/start-interview",
            json={
                "username": "Asha",
                "email": "asha@example.com",
                "role": "Backend Engineer",
                "difficulty": "Medium",
            },
        )
        self.assertEqual(resp.status_code, 200)
        return resp.json()["thread_id"]

    async def test_health_endpoint(self) -> None:
        resp = await self.client.get("/health")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json(), {"status": "ok"})

    async def test_start_interview_creates_uuid_and_persists(self) -> None:
        resp = await self.client.post(
            "/start-interview",
            json={
                "username": "Asha",
                "email": "asha@example.com",
                "role": "Backend Engineer",
                "difficulty": "Hard",
            },
        )
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertTrue(body["is_started"])
        parsed_uuid = uuid.UUID(body["thread_id"])
        self.assertEqual(str(parsed_uuid), body["thread_id"])

        row = self.store.rows[body["thread_id"]]
        self.assertEqual(row["username"], "Asha")
        self.assertEqual(row["email"], "asha@example.com")
        self.assertEqual(row["role"], "Backend Engineer")
        self.assertEqual(row["difficulty"], "Hard")
        self.assertEqual(row["status"], "started")

    async def test_continue_handles_start_normal_answers_and_persists_transcript_on_end(self) -> None:
        thread_id = await self._create_started_interview()

        # Turn 1: "start"
        self.fake_agent.invoke_handler = lambda payload, cfg: {
            "structured_response": InterviewTurnOutput(
                time=120,
                isEnded=False,
                response="Welcome Asha! Please introduce yourself.",
            )
        }
        resp1 = await self.client.post(
            "/continue",
            json={"threadId": thread_id, "userMessage": "start"},
        )
        self.assertEqual(resp1.status_code, 200)
        self.assertEqual(
            resp1.json(),
            {
                "response_text": "Welcome Asha! Please introduce yourself.",
                "time": 120,
                "is_ended": False,
            },
        )
        self.assertEqual(self.store.rows[thread_id]["status"], "in_progress")
        self.assertEqual(self.store.mark_in_progress_calls, [thread_id])

        first_payload, first_cfg = self.fake_agent.ainvoke_calls[0]
        self.assertEqual(first_cfg, {"configurable": {"thread_id": thread_id}})
        first_prompt = first_payload["messages"][0]["content"]
        self.assertIn("Asha", first_prompt)
        self.assertIn("Backend Engineer", first_prompt)
        self.assertIn("Medium", first_prompt)
        self.assertIn("self-introduction", first_prompt.lower())

        # Turn 2: normal answer with timing and isEnded=True
        self.fake_agent.state_by_thread[thread_id] = [
            SystemMessage(content="system prompt should be filtered out"),
            HumanMessage(content="Begin interview"),
            AIMessage(content="Welcome Asha! Please introduce yourself."),
            HumanMessage(content="I build distributed Python APIs."),
            AIMessage(content="Great overview. Thank you, that concludes our interview."),
        ]
        self.fake_agent.invoke_handler = lambda payload, cfg: {
            "structured_response": InterviewTurnOutput(
                time=60,
                isEnded=True,
                response="Great overview. Thank you, that concludes our interview.",
            )
        }
        resp2 = await self.client.post(
            "/continue",
            json={
                "threadId": thread_id,
                "userMessage": "I build distributed Python APIs.",
                "time_taken_seconds": 42,
            },
        )
        self.assertEqual(resp2.status_code, 200)
        self.assertEqual(
            resp2.json(),
            {
                "response_text": "Great overview. Thank you, that concludes our interview.",
                "time": 60,
                "is_ended": True,
            },
        )
        # Should not re-mark in_progress once already in_progress
        self.assertEqual(self.store.mark_in_progress_calls, [thread_id])

        second_payload, _ = self.fake_agent.ainvoke_calls[1]
        second_prompt = second_payload["messages"][0]["content"]
        self.assertIn("I build distributed Python APIs.", second_prompt)
        self.assertIn("42 seconds", second_prompt)

        # Transcript persisted and interview completed
        row = self.store.rows[thread_id]
        self.assertEqual(row["status"], "completed")
        self.assertEqual(
            row["transcript"],
            [
                {"role": "user", "content": "Begin interview"},
                {"role": "assistant", "content": "Welcome Asha! Please introduce yourself."},
                {"role": "user", "content": "I build distributed Python APIs."},
                {
                    "role": "assistant",
                    "content": "Great overview. Thank you, that concludes our interview.",
                },
            ],
        )

        # Turn 3: subsequent /continue on completed interview returns 400
        resp3 = await self.client.post(
            "/continue",
            json={"threadId": thread_id, "userMessage": "one more"},
        )
        self.assertEqual(resp3.status_code, 400)

    async def test_continue_returns_404_when_missing(self) -> None:
        resp = await self.client.post(
            "/continue",
            json={"threadId": "nonexistent-thread", "userMessage": "start"},
        )
        self.assertEqual(resp.status_code, 404)

    async def test_continue_returns_429_immediately_without_retries_on_rate_limit(self) -> None:
        thread_id = await self._create_started_interview()
        self.fake_agent.invoke_handler = lambda payload, cfg: ModelRateLimitError("429 quota")

        with patch.object(backend_main.asyncio, "sleep", new_callable=AsyncMock) as mock_sleep:
            resp = await self.client.post(
                "/continue",
                json={"threadId": thread_id, "userMessage": "start"},
            )

        self.assertEqual(resp.status_code, 429)
        self.assertEqual(len(self.fake_agent.ainvoke_calls), 1)
        mock_sleep.assert_not_awaited()

    async def test_speak_response_plain_text_and_json_wrapped_stream_audio_wav(self) -> None:
        captured_requests: list[dict[str, Any]] = []
        fake_response_1 = FakeStreamResponse([b"RIFF", b"WAVEfmt "])
        fake_response_2 = FakeStreamResponse([b"RIFF", b"DATA"])

        clients = iter(
            [
                FakeHttpxAsyncClient(fake_response_1, captured_requests),
                FakeHttpxAsyncClient(fake_response_2, captured_requests),
            ]
        )

        with patch.object(
            backend_main.httpx,
            "AsyncClient",
            side_effect=lambda *args, **kwargs: next(clients),
        ):
            plain_resp = await self.client.post(
                "/speak-response",
                json={"text": "Hello candidate, tell me about yourself."},
            )
            self.assertEqual(plain_resp.status_code, 200)
            self.assertTrue(plain_resp.headers["content-type"].startswith("audio/wav"))
            self.assertEqual(plain_resp.content, b"RIFFWAVEfmt ")

            json_resp = await self.client.post(
                "/speak-response",
                json={"text": '{"response": "Unwrapped response text."}'},
            )
            self.assertEqual(json_resp.status_code, 200)
            self.assertTrue(json_resp.headers["content-type"].startswith("audio/wav"))
            self.assertEqual(json_resp.content, b"RIFFDATA")

        self.assertEqual(
            captured_requests[0]["json"]["text"],
            "Hello candidate, tell me about yourself.",
        )
        self.assertEqual(
            captured_requests[1]["json"]["text"],
            "Unwrapped response text.",
        )
        self.assertEqual(captured_requests[0]["headers"]["api-key"], "test-murf-key")

    async def test_speak_response_rejects_empty_text(self) -> None:
        resp_blank = await self.client.post("/speak-response", json={"text": "   "})
        self.assertEqual(resp_blank.status_code, 400)

        resp_empty_json = await self.client.post(
            "/speak-response",
            json={"text": '{"response": "   "}'},
        )
        self.assertEqual(resp_empty_json.status_code, 400)

    async def test_end_interview_saves_transcript_and_marks_completed(self) -> None:
        thread_id = await self._create_started_interview()
        self.store.rows[thread_id]["status"] = "in_progress"
        self.fake_agent.state_by_thread[thread_id] = [
            HumanMessage(content="start"),
            AIMessage(content="Tell me about your background."),
            HumanMessage(content="I have 4 years of backend experience."),
        ]

        resp = await self.client.post("/end-interview", json={"threadId": thread_id})
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json(), {"status": "ended", "thread_id": thread_id})

        row = self.store.rows[thread_id]
        self.assertEqual(row["status"], "completed")
        self.assertEqual(
            row["transcript"],
            [
                {"role": "user", "content": "start"},
                {"role": "assistant", "content": "Tell me about your background."},
                {"role": "user", "content": "I have 4 years of backend experience."},
            ],
        )

        # Calling /end-interview again on completed interview is idempotent
        resp_again = await self.client.post("/end-interview", json={"threadId": thread_id})
        self.assertEqual(resp_again.status_code, 200)
        self.assertEqual(len(self.store.complete_calls), 1)

        resp_missing = await self.client.post(
            "/end-interview",
            json={"threadId": "missing-id"},
        )
        self.assertEqual(resp_missing.status_code, 404)

    async def test_get_feedback_enforces_completed_status_and_non_empty_transcript(self) -> None:
        resp_missing = await self.client.post("/get-feedback", json={"threadId": "missing"})
        self.assertEqual(resp_missing.status_code, 404)

        thread_id = await self._create_started_interview()
        resp_started = await self.client.post("/get-feedback", json={"threadId": thread_id})
        self.assertEqual(resp_started.status_code, 400)

        self.store.rows[thread_id]["status"] = "in_progress"
        resp_in_progress = await self.client.post(
            "/get-feedback",
            json={"threadId": thread_id},
        )
        self.assertEqual(resp_in_progress.status_code, 400)

        self.store.rows[thread_id]["status"] = "completed"
        self.store.rows[thread_id]["transcript"] = []
        resp_empty_tx = await self.client.post("/get-feedback", json={"threadId": thread_id})
        self.assertEqual(resp_empty_tx.status_code, 400)

    async def test_get_feedback_backoff_succeeds_on_6th_try_and_reuses_saved_feedback(self) -> None:
        thread_id = await self._create_started_interview()
        self.store.rows[thread_id]["status"] = "completed"
        self.store.rows[thread_id]["transcript"] = [
            {"role": "assistant", "content": "Explain indexing."},
            {"role": "user", "content": "B-tree indexes speed up range and point lookups."},
        ]

        attempts = 0

        class FlakyFeedbackAgent:
            async def ainvoke(self, payload: dict[str, Any]) -> dict[str, Any]:
                nonlocal attempts
                attempts += 1
                if attempts < 6:
                    raise ModelRateLimitError(f"rate limit #{attempts}")
                return {"messages": [AIMessage(content="Strong explanation of B-tree indexes.")]}

        with (
            patch.object(backend_main, "create_agent", return_value=FlakyFeedbackAgent()) as mock_create_agent,
            patch.object(backend_main.asyncio, "sleep", new_callable=AsyncMock) as mock_sleep,
        ):
            resp = await self.client.post("/get-feedback", json={"threadId": thread_id})

        self.assertEqual(resp.status_code, 200)
        self.assertEqual(
            resp.json(),
            {
                "status": "feedback",
                "ai_feedback": "Strong explanation of B-tree indexes.",
            },
        )
        self.assertEqual(attempts, 6)
        self.assertEqual(
            [call.args[0] for call in mock_sleep.await_args_list],
            [1.0, 2.0, 4.0, 8.0, 16.0],
        )
        self.assertEqual(
            self.store.rows[thread_id]["feedback"],
            "Strong explanation of B-tree indexes.",
        )
        mock_create_agent.assert_called_once()

        # Subsequent call reuses DB feedback without invoking LLM agent
        with patch.object(backend_main, "create_agent") as mock_create_agent_again:
            cached_resp = await self.client.post("/get-feedback", json={"threadId": thread_id})
        self.assertEqual(cached_resp.status_code, 200)
        self.assertEqual(
            cached_resp.json(),
            {
                "status": "feedback",
                "ai_feedback": "Strong explanation of B-tree indexes.",
            },
        )
        mock_create_agent_again.assert_not_called()

    async def test_get_feedback_returns_429_after_6_rate_limit_failures(self) -> None:
        thread_id = await self._create_started_interview()
        self.store.rows[thread_id]["status"] = "completed"
        self.store.rows[thread_id]["transcript"] = [
            {"role": "assistant", "content": "Explain caching."},
            {"role": "user", "content": "Cache aside stores hot reads in Redis."},
        ]

        attempts = 0

        class AlwaysRateLimitedAgent:
            async def ainvoke(self, payload: dict[str, Any]) -> dict[str, Any]:
                nonlocal attempts
                attempts += 1
                raise ModelRateLimitError(f"persistent rate limit #{attempts}")

        with (
            patch.object(backend_main, "create_agent", return_value=AlwaysRateLimitedAgent()),
            patch.object(backend_main.asyncio, "sleep", new_callable=AsyncMock) as mock_sleep,
        ):
            resp = await self.client.post("/get-feedback", json={"threadId": thread_id})

        self.assertEqual(resp.status_code, 429)
        self.assertEqual(attempts, 6)
        self.assertEqual(
            [call.args[0] for call in mock_sleep.await_args_list],
            [1.0, 2.0, 4.0, 8.0, 16.0],
        )
        self.assertIsNone(self.store.rows[thread_id]["feedback"])
        self.assertEqual(self.store.save_feedback_calls, [])

    async def test_lifespan_initializes_and_closes_pool(self) -> None:
        events: list[str] = []

        class FakePool:
            async def open(self) -> None:
                events.append("open")

            async def close(self) -> None:
                events.append("close")

        fake_pool = FakePool()
        fake_checkpointer = object()
        fake_model = object()
        fake_agent = object()

        async def fake_init_db(pool: Any) -> Any:
            self.assertIs(pool, fake_pool)
            events.append("init_db")
            return fake_checkpointer

        with (
            patch.object(
                backend_main,
                "_load_required_env",
                return_value=("g-key", "m-key", "postgresql://user:pass@localhost/db"),
            ),
            patch.object(backend_main, "create_pool", return_value=fake_pool),
            patch.object(backend_main, "init_db", side_effect=fake_init_db),
            patch.object(backend_main, "init_chat_model", return_value=fake_model),
            patch.object(backend_main, "create_agent", return_value=fake_agent),
        ):
            async with backend_main.lifespan(backend_main.app):
                self.assertIs(backend_main.app.state.pool, fake_pool)
                self.assertIs(backend_main.app.state.checkpointer, fake_checkpointer)
                self.assertIs(backend_main.app.state.model, fake_model)
                self.assertIs(backend_main.app.state.agent, fake_agent)
                self.assertEqual(backend_main.app.state.murf_api_key, "m-key")

        self.assertEqual(events, ["open", "init_db", "close"])


if __name__ == "__main__":
    unittest.main()
