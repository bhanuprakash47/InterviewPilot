# InterviewPilot

InterviewPilot is a voice-enabled AI mock interview app. Enter your name, role
or subject, and difficulty; the AI interviewer Priya asks questions, responds
to typed or spoken answers, and speaks feedback aloud.

## Features

- Start and end a mock interview.
- Get role- and difficulty-aware questions and concise feedback from Gemini.
- Type answers or use browser speech recognition where supported.
- Get five minutes per question; answers are submitted automatically when time runs out.
- The AI receives the time taken with each answer.
- Read Priya's generated questions and feedback while the interview is in progress.
- Hear Priya's generated speech from Murf.
- Request a written performance summary after ending the interview.
- Handle upstream AI and speech-service rate limits with clear API errors.

## Project layout

```text
.
├── backend/
│   ├── .env                 # Local API keys and DATABASE_URL; do not commit
│   ├── .gitignore
│   ├── db.py                # Neon PostgreSQL pool, checkpointer, and interview queries
│   ├── main.py              # FastAPI app and API routes
│   ├── model.py             # Request and response models
│   ├── requirements.txt
│   └── test_backend.py      # Automated backend unit tests
├── frontend/
│   ├── index.html
│   ├── index.js
│   └── styles.css
└── README.md
```

## Requirements

- Python 3.10 or later
- A Google Gemini API key
- A Murf API key
- A Neon PostgreSQL database (`DATABASE_URL`)
- A modern browser; microphone input depends on browser speech-recognition support

## Run locally

From the repository root, create and activate a virtual environment, then
install the backend dependencies:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend\requirements.txt
```

Create `backend/.env` with your provider keys and Neon PostgreSQL connection string:

```dotenv
GEMINI_API_KEY=your_gemini_api_key
MURF_API_KEY=your_murf_api_key
DATABASE_URL=postgresql://user:password@ep-example.neon.tech/neondb?sslmode=require
```

Start the backend from the repository root:

```powershell
uvicorn backend.main:app --reload
```

The API will be available at `http://127.0.0.1:8000`; its health endpoint is
`http://127.0.0.1:8000/health`.

In another PowerShell window, serve the frontend locally:

```powershell
Set-Location frontend
python -m http.server 5500
```

Open `http://localhost:5500`. The frontend sends API requests to the local
backend at `http://127.0.0.1:8000`.

### Running tests

Run the backend test suite from the repository root:

```powershell
.\.venv\Scripts\python.exe -m unittest -v backend.test_backend
```

## API endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Health check |
| `POST` | `/start-interview` | Create a UUID `thread_id`, store candidate metadata in Neon PostgreSQL, and return `{is_started, thread_id}` |
| `POST` | `/continue` | Run a LangGraph `AsyncPostgresSaver` turn for `threadId`, return `{response_text, time, is_ended}`, and persist the transcript when `is_ended` is true |
| `POST` | `/speak-response` | Stream `audio/wav` from Murf for plain text or `{"response": "..."}` |
| `POST` | `/end-interview` | Persist the transcript from LangGraph state and mark the interview `completed` |
| `POST` | `/get-feedback` | Return cached or newly generated feedback using 6-try exponential backoff on `429` rate limits |

## Deployment

The frontend and backend can be deployed as separate services from this
repository.

### Backend on Render

Create a Python web service with:

- **Root Directory:** `backend`
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `uvicorn main:app --host 0.0.0.0 --port $PORT`
- **Environment variables:** `GEMINI_API_KEY`, `MURF_API_KEY`, and `DATABASE_URL` (do not wrap the `DATABASE_URL` value in quotes in Render)

Render provides `$PORT` at runtime; it does not need to be added to the Python
code.

### Frontend on Vercel

Create a static frontend project with:

- **Root Directory:** `frontend`
- **Build Command:** leave blank
- **Output Directory:** `.`

The frontend defaults to the local backend. Before deploying it, change the
API base URL in `frontend/index.js` to the deployed Render service URL:

```js
const API_URL = "https://interviewpilot-3sfo.onrender.com";
```

Keep this as the public API base URL only. Provider API keys belong in the
backend environment, never in frontend code.

## Configuration and limitations

- The backend currently allows requests from all origins through CORS. For a
  production deployment, restrict `allow_origins` in `backend/main.py` to the
  deployed frontend URL.
- Interview state and transcripts are persisted in Neon PostgreSQL using
  LangGraph's `AsyncPostgresSaver` checkpointer and the `interviews` table,
  with each session isolated by its generated UUID `thread_id`.
- Interview prompts and answers are sent to Gemini to generate responses, and
  generated responses are sent to Murf for speech. Review those providers'
  policies before using sensitive information.
- Do not commit `backend/.env`. If a key has been exposed, revoke it with its
  provider and replace it in your local environment and deployment settings.
