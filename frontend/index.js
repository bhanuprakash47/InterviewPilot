const micbtn = document.getElementById("button");
const spokenText = document.getElementById("spokenText");
const micButtonLabel = document.getElementById("micButtonLabel");
const submitBtn = document.getElementById("subminBtn");
const detailsForm = document.getElementById("interviewDetails");
const detailsFields = document.getElementById("detailsFields");
const candidateName = document.getElementById("candidateName");
const subject = document.getElementById("subject");
const difficulty = document.getElementById("difficulty");
const startInterviewBtn = document.getElementById("startInterviewBtn");
const endInterviewBtn = document.getElementById("endInterviewBtn");
const interviewStatus = document.getElementById("interviewStatus");
const assistantStatus = document.getElementById("assistantStatus");
const voiceVisualizer = document.getElementById("voiceVisualizer");
const audioPlayer = document.getElementById("aiAudio");
const aiResponseText = document.getElementById("aiResponseText");
const feedbackText = document.getElementById("feedbackText");
const feedbackStatus = document.getElementById("feedbackStatus");
const getFeedbackBtn = document.getElementById("getFeedbackBtn");
const toggleAiMuteBtn = document.getElementById("toggleAiMuteBtn");
const aiMuteButtonLabel = document.getElementById("aiMuteButtonLabel");
const questionTimer = document.getElementById("questionTimer");
const questionTimeRemaining = document.getElementById("questionTimeRemaining");
const questionTimerHint = document.getElementById("questionTimerHint");

const SpeechRecognition =
  window.SpeechRecognition || window.webkitSpeechRecognition;

const API_URL = "https://interviewpilot-3sfo.onrender.com";
let interviewState = "idle";
let isListening = false;
let assistantSpeaking = false;
let waitingForAssistant = false;
let isSubmittingAnswer = false;
let currentAudioUrl = null;
let baseText = "";
let recognition = null;
let interviewEnded = false;
let questionTimerInterval = null;
let questionTimerStartedAt = null;
let questionElapsedMilliseconds = 0;
let questionTimeLimitSeconds = null;
let currentResponseIsEnded = false;
let assistantResponseAudioEnded = false;
let assistantResponseEndHandled = false;

function updateAnswerControls() {
  const canAnswer =
    interviewState === "active" &&
    !assistantSpeaking &&
    !waitingForAssistant &&
    !isSubmittingAnswer;

  micbtn.disabled = !SpeechRecognition || !canAnswer;
  submitBtn.disabled = !canAnswer;
}

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
}

function renderQuestionTimer(secondsRemaining) {
  questionTimeRemaining.textContent = formatTime(secondsRemaining);
  questionTimeRemaining.setAttribute(
    "datetime",
    `PT${Math.max(0, secondsRemaining)}S`,
  );
  questionTimer.classList.toggle(
    "is-expiring",
    secondsRemaining > 0 && secondsRemaining <= 60,
  );
}

function stopQuestionTimer() {
  if (questionTimerInterval !== null) {
    window.clearInterval(questionTimerInterval);
    questionTimerInterval = null;
  }

  if (questionTimerStartedAt !== null) {
    questionElapsedMilliseconds += performance.now() - questionTimerStartedAt;
    questionTimerStartedAt = null;
  }

  return Math.floor(questionElapsedMilliseconds / 1000);
}

function startQuestionTimer(elapsedSeconds = 0) {
  if (interviewState !== "active" || assistantSpeaking || waitingForAssistant) {
    return;
  }
  if (
    !Number.isInteger(questionTimeLimitSeconds) ||
    questionTimeLimitSeconds <= 0
  ) {
    questionTimerHint.textContent =
      "Waiting for Priya to provide this question's time limit.";
    return;
  }
  if (questionTimerInterval !== null) {
    window.clearInterval(questionTimerInterval);
    questionTimerInterval = null;
  }

  questionElapsedMilliseconds = elapsedSeconds * 1000;
  if (elapsedSeconds >= questionTimeLimitSeconds) {
    questionTimerStartedAt = null;
    renderQuestionTimer(0);
    questionTimerHint.textContent =
      "Time limit reached. Submit your answer to continue.";
    return;
  }

  questionTimerStartedAt = performance.now();
  const deadline =
    questionTimerStartedAt +
    (questionTimeLimitSeconds - elapsedSeconds) * 1000;

  questionTimerHint.textContent = "Time remaining for your answer";
  const updateTimer = () => {
    const remaining = Math.max(
      0,
      Math.ceil((deadline - performance.now()) / 1000),
    );
    renderQuestionTimer(remaining);

    if (remaining === 0) {
      window.clearInterval(questionTimerInterval);
      questionTimerInterval = null;
      questionTimerHint.textContent = "Time is up. Submitting your answer...";
      void submitAnswer(true);
    }
  };

  renderQuestionTimer(questionTimeLimitSeconds - elapsedSeconds);
  updateTimer();
  questionTimerInterval = window.setInterval(updateTimer, 1000);
}

function setInterviewState(state) {
  interviewState = state;
  startInterviewBtn.disabled = state !== "idle";
  endInterviewBtn.disabled = state !== "active";
  detailsFields.disabled = state !== "idle";
  updateAnswerControls();
}

function getInterviewDetails() {
  return {
    name: candidateName.value.trim(),
    subject: subject.value.trim(),
    difficulty: difficulty.value,
  };
}

function parseInterviewResponse(result) {
  let turn = result;
  if (typeof result?.ai_response === "string") {
    const jsonText = result.ai_response
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "");
    try {
      turn = JSON.parse(jsonText);
    } catch (error) {
      throw new Error("The AI response did not contain valid interview JSON.");
    }
  }

  if (!turn || typeof turn !== "object" || Array.isArray(turn)) {
    throw new Error("The AI returned an invalid interview response.");
  }

  const rawTime = turn.time;
  const timeSeconds =
    typeof rawTime === "number"
      ? rawTime
      : typeof rawTime === "string" && /^\d+$/.test(rawTime.trim())
        ? Number(rawTime)
        : NaN;
  if (!Number.isInteger(timeSeconds) || timeSeconds < 1) {
    throw new Error("The AI returned an invalid question time.");
  }

  let isEnded;
  if (typeof turn.isEnded === "boolean") {
    isEnded = turn.isEnded;
  } else if (
    typeof turn.isEnded === "string" &&
    /^(true|false)$/i.test(turn.isEnded.trim())
  ) {
    isEnded = turn.isEnded.trim().toLowerCase() === "true";
  } else {
    throw new Error("The AI response is missing a valid isEnded value.");
  }

  if (typeof turn.response !== "string" || !turn.response.trim()) {
    throw new Error("The AI response is missing its spoken response.");
  }

  return {
    timeSeconds,
    isEnded,
    response: turn.response.trim(),
  };
}

async function getErrorMessage(response) {
  try {
    const errorPayload = await response.json();
    if (typeof errorPayload.detail === "string") {
      return errorPayload.detail;
    }
  } catch (error) {
    console.error("Could not read the API error response:", error);
  }
  return `Request failed with status ${response.status}`;
}

async function requestInterviewResponse(payload) {
  const response = await fetch(`${API_URL}/start-interview`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await getErrorMessage(response));
  }

  const result = await response.json();
  const interviewTurn = parseInterviewResponse(result);
  questionTimeLimitSeconds = interviewTurn.timeSeconds;
  currentResponseIsEnded = interviewTurn.isEnded;
  assistantResponseAudioEnded = false;
  assistantResponseEndHandled = false;
  renderQuestionTimer(questionTimeLimitSeconds);
  questionTimerHint.textContent =
    `AI set ${formatTime(questionTimeLimitSeconds)} for this question. The timer starts after Priya finishes speaking.`;
  if (payload.action === "answer") {
    spokenText.value = "";
    baseText = "";
  }
  aiResponseText.value = interviewTurn.response;
  assistantStatus.textContent = "Priya's response is ready. Preparing audio...";
  waitingForAssistant = true;
  updateAnswerControls();

  const audioResponse = await fetch(`${API_URL}/speak-response`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: JSON.stringify({ response: interviewTurn.response }),
    }),
  });
  if (!audioResponse.ok) {
    throw new Error(await getErrorMessage(audioResponse));
  }

  const contentType = audioResponse.headers.get("content-type") || "";
  if (!contentType.toLowerCase().startsWith("audio/")) {
    throw new Error("The speech service returned an invalid audio response.");
  }

  const audioBlob = await audioResponse.blob();
  if (!audioBlob.size) {
    throw new Error("The speech service returned empty audio.");
  }
  const audioUrl = URL.createObjectURL(audioBlob);

  audioPlayer.pause();
  if (currentAudioUrl) {
    URL.revokeObjectURL(currentAudioUrl);
  }
  currentAudioUrl = audioUrl;
  audioPlayer.src = audioUrl;

  try {
    await audioPlayer.play();
  } catch (error) {
    waitingForAssistant = false;
    assistantSpeaking = false;
    voiceVisualizer.classList.remove("is-speaking");
    updateAnswerControls();
    throw error;
  }
}

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = "en-US";
  recognition.continuous = true;
  recognition.interimResults = true;

  recognition.onresult = (event) => {
    let sessionTranscript = "";

    for (let i = 0; i < event.results.length; i++) {
      sessionTranscript += event.results[i][0].transcript;
    }

    spokenText.value = baseText
      ? `${baseText} ${sessionTranscript.trimStart()}`
      : sessionTranscript;
  };

  recognition.onend = () => {
    isListening = false;
    micbtn.classList.remove("is-listening");
    micbtn.setAttribute("aria-pressed", "false");
    micButtonLabel.textContent = "Start microphone";
    if (
      interviewState === "active" &&
      !assistantSpeaking &&
      !waitingForAssistant
    ) {
      assistantStatus.textContent = "Ready for your answer.";
    }
  };

  recognition.onerror = (event) => {
    isListening = false;
    micbtn.classList.remove("is-listening");
    micbtn.setAttribute("aria-pressed", "false");
    micButtonLabel.textContent = "Start microphone";
    assistantStatus.textContent = `Microphone error: ${event.error}`;
    updateAnswerControls();
  };

  micbtn.addEventListener("click", () => {
    if (isListening) {
      recognition.stop();
      return;
    }

    baseText = spokenText.value.trim();
    isListening = true;
    micbtn.classList.add("is-listening");
    micbtn.setAttribute("aria-pressed", "true");
    micButtonLabel.textContent = "Stop microphone";
    assistantStatus.textContent = "Listening to your answer...";
    updateAnswerControls();

    try {
      recognition.start();
    } catch (error) {
      isListening = false;
      micbtn.classList.remove("is-listening");
      micbtn.setAttribute("aria-pressed", "false");
      micButtonLabel.textContent = "Start microphone";
      assistantStatus.textContent = "Could not start the microphone.";
      console.error("Could not start speech recognition:", error);
      updateAnswerControls();
    }
  });
} else {
  assistantStatus.textContent =
    "Speech recognition is unavailable. You can type your answers.";
}

setInterviewState("idle");
getFeedbackBtn.disabled = true;

toggleAiMuteBtn.addEventListener("click", () => {
  audioPlayer.muted = !audioPlayer.muted;
  const isMuted = audioPlayer.muted;
  toggleAiMuteBtn.setAttribute("aria-pressed", String(isMuted));
  aiMuteButtonLabel.textContent = isMuted ? "Unmute AI audio" : "Mute AI audio";
});

audioPlayer.addEventListener("play", () => {
  assistantSpeaking = true;
  waitingForAssistant = false;
  voiceVisualizer.classList.add("is-speaking");
  voiceVisualizer.setAttribute("aria-label", "Priya is speaking");
  assistantStatus.textContent = "Priya is speaking...";
  updateAnswerControls();
});

audioPlayer.addEventListener("pause", () => {
  assistantSpeaking = false;
  voiceVisualizer.classList.remove("is-speaking");
  if (!audioPlayer.ended && interviewState === "active") {
    voiceVisualizer.setAttribute("aria-label", "Priya is paused");
    assistantStatus.textContent = "Priya's response is paused.";
  }
  updateAnswerControls();
});

audioPlayer.addEventListener("ended", () => {
  assistantSpeaking = false;
  waitingForAssistant = false;
  assistantResponseAudioEnded = true;
  voiceVisualizer.classList.remove("is-speaking");
  voiceVisualizer.setAttribute("aria-label", "Priya has finished speaking");
  handleAssistantResponseEnded();
  updateAnswerControls();
});

function handleAssistantResponseEnded() {
  if (
    interviewState !== "active" ||
    !assistantResponseAudioEnded ||
    assistantResponseEndHandled
  ) {
    return;
  }

  assistantResponseEndHandled = true;
  if (currentResponseIsEnded) {
    assistantStatus.textContent = "Priya has finished the interview.";
    void endInterview(true);
    return;
  }

  assistantStatus.textContent = "Priya has finished. Your turn to answer.";
  questionTimerHint.textContent =
    `AI set ${formatTime(questionTimeLimitSeconds)}. Time is counting down for your answer.`;
  startQuestionTimer();
}

startInterviewBtn.addEventListener("click", async () => {
  if (!detailsForm.reportValidity()) {
    return;
  }

  const details = getInterviewDetails();
  if (!details.name || !details.subject) {
    alert("Enter your name and interview subject.");
    return;
  }

  setInterviewState("starting");
  stopQuestionTimer();
  questionElapsedMilliseconds = 0;
  questionTimeLimitSeconds = null;
  renderQuestionTimer(0);
  questionTimerHint.textContent =
    "Priya will set the time limit for each question.";
  interviewEnded = false;
  getFeedbackBtn.disabled = true;
  feedbackText.value = "";
  feedbackStatus.textContent =
    "End your interview to get a summary of your performance.";
  aiResponseText.value = "";
  interviewStatus.textContent = "Starting your interview with Priya...";
  assistantStatus.textContent = "Priya is preparing your first question...";

  try {
    await requestInterviewResponse({
      action: "start",
      isStarted: "yes",
      ...details,
    });
    setInterviewState("active");
    handleAssistantResponseEnded();
    if (interviewState === "active") {
      interviewStatus.textContent =
        "Interview in progress. Start is locked until you end.";
    }
  } catch (error) {
    console.error("Could not start interview:", error);
    waitingForAssistant = false;
    assistantSpeaking = false;
    setInterviewState("idle");
    interviewStatus.textContent = "Could not start the interview. Please try again.";
    assistantStatus.textContent =
      error instanceof Error
        ? error.message
        : "Could not load Priya's first question. Check the browser console.";
  }
});

async function submitAnswer(isAutomatic = false) {
  if (
    interviewState !== "active" ||
    assistantSpeaking ||
    waitingForAssistant ||
    isSubmittingAnswer
  ) {
    return;
  }

  let question = spokenText.value.trim();
  if (!question) {
    if (!isAutomatic) {
      alert("Speak or type an answer before submitting.");
      return;
    }
    question = `No answer was provided before the ${questionTimeLimitSeconds}-second time limit.`;
  }

  const timeTakenSeconds = stopQuestionTimer();
  isSubmittingAnswer = true;
  waitingForAssistant = true;
  updateAnswerControls();
  assistantStatus.textContent = isAutomatic
    ? "Time is up. Submitting your answer..."
    : "Preparing your AI feedback...";
  if (recognition && isListening) {
    recognition.stop();
  }

  try {
    await requestInterviewResponse({
      action: "answer",
      isStarted: "yes",
      ...getInterviewDetails(),
      question,
      time_taken_seconds: timeTakenSeconds,
    });
  } catch (error) {
    console.error("Could not submit answer:", error);
    waitingForAssistant = false;
    questionTimerHint.textContent =
      "The submission failed. Your remaining answer time has resumed.";
    startQuestionTimer(timeTakenSeconds);
    updateAnswerControls();
    assistantStatus.textContent =
      error instanceof Error
        ? error.message
        : "Could not load Priya's response. Check the browser console.";
  } finally {
    isSubmittingAnswer = false;
    updateAnswerControls();
  }
}

submitBtn.addEventListener("click", () => {
  void submitAnswer();
});

async function endInterview(automatic = false) {
  if (interviewState !== "active") {
    return;
  }

  setInterviewState("ending");
  stopQuestionTimer();
  questionTimerHint.textContent = "The question timer has stopped.";
  interviewStatus.textContent = "Ending your interview...";
  if (recognition && isListening) {
    recognition.stop();
  }
  if (!automatic) {
    audioPlayer.pause();
    audioPlayer.removeAttribute("src");
    audioPlayer.load();
    if (currentAudioUrl) {
      URL.revokeObjectURL(currentAudioUrl);
      currentAudioUrl = null;
    }
  }
  waitingForAssistant = false;
  assistantSpeaking = false;

  let endError = null;
  try {
    const response = await fetch(`${API_URL}/end-interview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isStarted: "no" }),
    });
    if (!response.ok) {
      throw new Error(await getErrorMessage(response));
    }
    interviewEnded = true;
  } catch (error) {
    endError = error;
    console.error("Could not notify backend that interview ended:", error);
  } finally {
    setInterviewState("idle");
    getFeedbackBtn.disabled = !interviewEnded;
    voiceVisualizer.classList.remove("is-speaking");
    voiceVisualizer.setAttribute("aria-label", "Priya is waiting");
    interviewStatus.textContent = endError
      ? "Interview ended here, but the backend did not confirm it."
      : "Interview ended. Update your details to start another.";
    assistantStatus.textContent = automatic
      ? "Priya has finished the interview."
      : "Priya is ready when you are.";
  }

  if (automatic && interviewEnded) {
    await loadInterviewFeedback();
  }
}

endInterviewBtn.addEventListener("click", () => {
  void endInterview();
});

async function loadInterviewFeedback() {
  if (!interviewEnded || interviewState !== "idle") {
    return;
  }

  getFeedbackBtn.disabled = true;
  feedbackStatus.textContent = "Preparing your interview feedback...";

  try {
    const response = await fetch(`${API_URL}/get-feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isEnded: true }),
    });
    if (!response.ok) {
      throw new Error(await getErrorMessage(response));
    }

    const result = await response.json();
    if (typeof result.ai_feedback !== "string" || !result.ai_feedback.trim()) {
      throw new Error("The AI returned empty interview feedback.");
    }
    feedbackText.value = result.ai_feedback;
    feedbackStatus.textContent = "Your interview feedback is ready.";
  } catch (error) {
    console.error("Could not load interview feedback:", error);
    feedbackStatus.textContent =
      error instanceof Error ? error.message : "Could not load interview feedback.";
    getFeedbackBtn.disabled = false;
  }
}

getFeedbackBtn.addEventListener("click", () => {
  void loadInterviewFeedback();
});

window.addEventListener("beforeunload", () => {
  if (currentAudioUrl) {
    URL.revokeObjectURL(currentAudioUrl);
  }
});
