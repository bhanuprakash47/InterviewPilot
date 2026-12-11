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

const SpeechRecognition =
  window.SpeechRecognition || window.webkitSpeechRecognition;

const API_URL =
  window.location.hostname === "localhost" ||
  window.location.hostname === "127.0.0.1"
    ? "http://127.0.0.1:8000"
    : "https://YOUR-RENDER-SERVICE.onrender.com";
let interviewState = "idle";
let isListening = false;
let assistantSpeaking = false;
let waitingForAssistant = false;
let currentAudioUrl = null;
let baseText = "";
let recognition = null;

function updateAnswerControls() {
  const canAnswer =
    interviewState === "active" && !assistantSpeaking && !waitingForAssistant;

  micbtn.disabled = !SpeechRecognition || !canAnswer;
  submitBtn.disabled = !canAnswer;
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

async function requestInterviewAudio(payload) {
  const response = await fetch(`${API_URL}/start-interview`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorPayload = await response.json();
    const errorMessage =
      typeof errorPayload.detail === "string"
        ? errorPayload.detail
        : `Request failed with status ${response.status}`;
    throw new Error(errorMessage);
  }

  const audioBlob = await response.blob();
  const audioUrl = URL.createObjectURL(audioBlob);

  audioPlayer.pause();
  if (currentAudioUrl) {
    URL.revokeObjectURL(currentAudioUrl);
  }
  currentAudioUrl = audioUrl;
  audioPlayer.src = audioUrl;

  waitingForAssistant = true;
  updateAnswerControls();
  try {
    await audioPlayer.play();
  } catch (error) {
    waitingForAssistant = false;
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
  voiceVisualizer.classList.remove("is-speaking");
  voiceVisualizer.setAttribute("aria-label", "Priya has finished speaking");
  if (interviewState === "active") {
    assistantStatus.textContent = "Priya has finished. Your turn to answer.";
  }
  updateAnswerControls();
});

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
  interviewStatus.textContent = "Starting your interview with Priya...";
  assistantStatus.textContent = "Priya is preparing your first question...";

  try {
    await requestInterviewAudio({
      action: "start",
      isStarted: "yes",
      ...details,
    });
    setInterviewState("active");
    interviewStatus.textContent = "Interview in progress. Start is locked until you end.";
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

submitBtn.addEventListener("click", async () => {
  if (interviewState !== "active" || assistantSpeaking || waitingForAssistant) {
    return;
  }

  const question = spokenText.value.trim();
  if (!question) {
    alert("Speak or type an answer before submitting.");
    return;
  }

  waitingForAssistant = true;
  updateAnswerControls();
  assistantStatus.textContent = "Preparing your AI feedback...";
  if (recognition && isListening) {
    recognition.stop();
  }

  try {
    await requestInterviewAudio({
      action: "answer",
      isStarted: "yes",
      ...getInterviewDetails(),
      question,
    });
  } catch (error) {
    console.error("Could not submit answer:", error);
    waitingForAssistant = false;
    updateAnswerControls();
    assistantStatus.textContent =
      error instanceof Error
        ? error.message
        : "Could not load Priya's response. Check the browser console.";
  }
});

endInterviewBtn.addEventListener("click", async () => {
  if (interviewState !== "active") {
    return;
  }

  setInterviewState("ending");
  interviewStatus.textContent = "Ending your interview...";
  if (recognition && isListening) {
    recognition.stop();
  }
  audioPlayer.pause();
  audioPlayer.removeAttribute("src");
  audioPlayer.load();
  if (currentAudioUrl) {
    URL.revokeObjectURL(currentAudioUrl);
    currentAudioUrl = null;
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
      throw new Error(`Request failed with status ${response.status}`);
    }
  } catch (error) {
    endError = error;
    console.error("Could not notify backend that interview ended:", error);
  } finally {
    setInterviewState("idle");
    voiceVisualizer.classList.remove("is-speaking");
    voiceVisualizer.setAttribute("aria-label", "Priya is waiting");
    interviewStatus.textContent = endError
      ? "Interview ended here, but the backend did not confirm it."
      : "Interview ended. Update your details to start another.";
    assistantStatus.textContent = "Priya is ready when you are.";
  }
});

window.addEventListener("beforeunload", () => {
  if (currentAudioUrl) {
    URL.revokeObjectURL(currentAudioUrl);
  }
});