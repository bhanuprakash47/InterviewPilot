from typing import Any

from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import AsyncConnectionPool

CREATE_INTERVIEWS_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS interviews (
    thread_id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    email TEXT NOT NULL,
    role TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'started',
    transcript JSONB,
    feedback TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ
);
"""


def create_pool(database_url: str) -> AsyncConnectionPool:
    """Create a lazily opened async PostgreSQL connection pool."""
    return AsyncConnectionPool(
        conninfo=database_url,
        open=False,
        min_size=1,
        max_size=5,
        check=AsyncConnectionPool.check_connection,
        kwargs={
            "autocommit": True,
            "prepare_threshold": 0,
            "row_factory": dict_row,
        },
    )


async def init_db(pool: AsyncConnectionPool) -> AsyncPostgresSaver:
    """Initialize LangGraph checkpointer tables and the interviews table."""
    checkpointer = AsyncPostgresSaver(pool)
    await checkpointer.setup()
    async with pool.connection() as conn:
        await conn.execute(CREATE_INTERVIEWS_TABLE_SQL)
    return checkpointer


async def create_interview(
    pool: AsyncConnectionPool,
    thread_id: str,
    username: str,
    email: str,
    role: str,
    difficulty: str,
) -> None:
    """Insert a newly started interview record."""
    async with pool.connection() as conn:
        await conn.execute(
            """
            INSERT INTO interviews (thread_id, username, email, role, difficulty)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (thread_id, username, email, role, difficulty),
        )


async def get_interview(
    pool: AsyncConnectionPool,
    thread_id: str,
) -> dict[str, Any] | None:
    """Fetch an interview record by thread_id, or None if not found."""
    async with pool.connection() as conn:
        async with conn.cursor() as cur:
            await cur.execute(
                """
                SELECT
                    thread_id,
                    username,
                    email,
                    role,
                    difficulty,
                    status,
                    transcript,
                    feedback,
                    created_at,
                    ended_at
                FROM interviews
                WHERE thread_id = %s
                """,
                (thread_id,),
            )
            return await cur.fetchone()


async def mark_interview_in_progress(
    pool: AsyncConnectionPool,
    thread_id: str,
) -> None:
    """Transition an interview record to in_progress status."""
    async with pool.connection() as conn:
        await conn.execute(
            """
            UPDATE interviews
            SET status = 'in_progress'
            WHERE thread_id = %s
            """,
            (thread_id,),
        )


async def complete_interview(
    pool: AsyncConnectionPool,
    thread_id: str,
    transcript: list[dict[str, str]],
) -> None:
    """Mark an interview completed and store its transcript."""
    async with pool.connection() as conn:
        await conn.execute(
            """
            UPDATE interviews
            SET status = 'completed',
                transcript = %s,
                ended_at = NOW()
            WHERE thread_id = %s
            """,
            (Jsonb(transcript), thread_id),
        )


async def save_feedback(
    pool: AsyncConnectionPool,
    thread_id: str,
    feedback: str,
) -> None:
    """Persist generated AI feedback for an interview."""
    async with pool.connection() as conn:
        await conn.execute(
            """
            UPDATE interviews
            SET feedback = %s
            WHERE thread_id = %s
            """,
            (feedback, thread_id),
        )
