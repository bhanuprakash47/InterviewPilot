# InterviewPilot

InterviewPilot is a voice-enabled AI mock interview app. Enter your name, role
or subject, and difficulty; the AI interviewer Priya asks questions, responds
to typed or spoken answers, and speaks feedback aloud.

## Features

- Start and end a mock interview.
- Get role- and difficulty-aware questions and concise feedback from Gemini.
- Type answers or use browser speech recognition where supported.
- Hear Priya's generated speech from Murf.
- Handle upstream AI and speech-service rate limits with clear API errors.

## Project layout

```text
.
├── backend/
│   ├── .env                 # Local API keys; do not commit
│   ├── .gitignore
│   ├── main.py              # FastAPI app and API routes
│   ├── model.py             # Request models
│   └── requirements.txt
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
- A modern browser; microphone input depends on browser speech-recognition support

## Run locally

From the repository root, create and activate a virtual environment, then
install the backend dependencies:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend\requirements.txt
```

Create `backend/.env` with your provider keys:

```dotenv
GEMINI_API_KEY=your_gemini_api_key
MURF_API_KEY=your_murf_api_key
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

Open `http://localhost:5500`. The frontend sends API requests to the configured
Render backend URL in `frontend/index.js`.

## API endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Health check |
| `POST` | `/start-interview` | Start an interview or submit an answer; returns streamed WAV audio |
| `POST` | `/end-interview` | End the interview and reset in-memory state |

## Deployment

The frontend and backend can be deployed as separate services from this
repository.

### Backend on Render

Create a Python web service with:

- **Root Directory:** `backend`
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `uvicorn main:app --host 0.0.0.0 --port $PORT`
- **Environment variables:** `GEMINI_API_KEY` and `MURF_API_KEY`

Render provides `$PORT` at runtime; it does not need to be added to the Python
code.

### Frontend on Vercel

Create a static frontend project with:

- **Root Directory:** `frontend`
- **Build Command:** leave blank
- **Output Directory:** `.`

The frontend is configured to call the deployed Render service. Update the
API base URL in `frontend/index.js` if the service URL changes:

```js
const API_URL = "https://interviewpilot-3sfo.onrender.com";
```

Keep this as the public API base URL only. Provider API keys belong in the
backend environment, never in frontend code.

## Configuration and limitations

- The backend currently allows requests from all origins through CORS. For a
  production deployment, restrict `allow_origins` in `backend/main.py` to the
  deployed frontend URL.
- Interview state uses an in-memory checkpointer and a single configured thread
  ID. State is not persistent across backend restarts and is not isolated per
  visitor, so this setup is intended for a demo rather than concurrent users.
- Interview prompts and answers are sent to Gemini to generate responses, and
  generated responses are sent to Murf for speech. Review those providers'
  policies before using sensitive information.
- Do not commit `backend/.env`. If a key has been exposed, revoke it with its
  provider and replace it in your local environment and deployment settings.
