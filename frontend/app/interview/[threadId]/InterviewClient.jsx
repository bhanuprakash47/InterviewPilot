"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import axios from "axios";
import Header from "../../components/Header";
import { apiUrl, getApiErrorMessage } from "../../lib/api";
import "./index.css";

function createMessage(role, content) {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    role,
    content,
  };
}

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function getErrorMessage(error, fallback) {
  return getApiErrorMessage(error, fallback);
}

export default function InterviewClient({ threadId }) {
  const router = useRouter();
  const [phase, setPhase] = useState("loading");
  const [messages, setMessages] = useState([]);
  const [answer, setAnswer] = useState("");
  const [interviewError, setInterviewError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [feedbackError, setFeedbackError] = useState("");
  const [feedbackLoading, setFeedbackLoading] = useState(false);
  const [timeLimit, setTimeLimit] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [storageWarning, setStorageWarning] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [audioStatus, setAudioStatus] = useState("idle");
  const [audioError, setAudioError] = useState("");
  const audioRef = useRef(null);
  const spokenMessageIds = useRef(new Set());
  const transcriptEndRef = useRef(null);
  const answerStartedAt = useRef(0);
  const initialized = useRef(false);
  const exitRequested = useRef(false);
  const recognitionRef = useRef(null);
  const voiceBase = useRef("");

  const speakMessage = useCallback(async (message) => {
    if (exitRequested.current) {
      return;
    }

    setAudioError("");
    setAudioStatus("loading");
    try {
      const response = await axios.post(
        apiUrl("/speak-response"),
        { text: message.content },
        { responseType: "blob" },
      );
      const audioObjectUrl = URL.createObjectURL(response.data);
      if (exitRequested.current) {
        URL.revokeObjectURL(audioObjectUrl);
        return;
      }
      setAudioUrl(audioObjectUrl);
    } catch (error) {
      setAudioStatus("error");
      setAudioError(
        await getErrorMessage(
          error,
          "Priya's voice is unavailable right now.",
        ),
      );
    }
  }, []);

  const loadFeedback = useCallback(async () => {
    if (!threadId) {
      return;
    }

    setFeedbackLoading(true);
    setFeedbackError("");
    try {
      const { data } = await axios.post(apiUrl("/get-feedback"), { threadId });
      setFeedback(data.ai_feedback || "");
      setPhase("complete");
    } catch (error) {
      setFeedbackError(
        await getErrorMessage(
          error,
          "We couldn't prepare your feedback right now. Please try again.",
        ),
      );
    } finally {
      setFeedbackLoading(false);
    }
  }, [threadId]);

  const finalizeInterview = useCallback(async () => {
    setPhase("ending");
    setInterviewError("");
    try {
      await axios.post(apiUrl("/end-interview"), { threadId });
      setPhase("complete");
      await loadFeedback();
    } catch (error) {
      setInterviewError(
        await getErrorMessage(
          error,
          "We couldn't end the interview. Check your connection and try again.",
        ),
      );
      setPhase("error");
    }
  }, [loadFeedback, threadId]);

  const startInterview = useCallback(async () => {
    setPhase("loading");
    setInterviewError("");
    try {
      const { data } = await axios.post(apiUrl("/continue"), {
        threadId,
        userMessage: "start",
      });
      const openingMessage = createMessage("assistant", data.response_text);
      setMessages([openingMessage]);
      setTimeLimit(data.time);
      setRemainingSeconds(data.time);

      if (data.is_ended) {
        setPhase("complete");
        await loadFeedback();
      } else {
        setPhase("speaking");
      }
    } catch (error) {
      setInterviewError(
        await getErrorMessage(
          error,
          "We couldn't connect to the interview. Check your connection and try again.",
        ),
      );
      setPhase("error");
    }
  }, [loadFeedback, threadId]);

  useEffect(() => {
    if (!threadId || initialized.current) {
      return;
    }
    initialized.current = true;

    async function restoreOrStart() {
      let savedSession = null;
      try {
        const saved = window.sessionStorage.getItem(`interview-${threadId}`);
        savedSession = saved ? JSON.parse(saved) : null;
      } catch {
        setStorageWarning(true);
      }

      if (Array.isArray(savedSession?.messages) && savedSession.messages.length > 0) {
        exitRequested.current = Boolean(savedSession.exitRequested);
        setMessages(savedSession.messages);
        setFeedback(savedSession.feedback || "");
        setTimeLimit(savedSession.timeLimit || 0);
        setRemainingSeconds(savedSession.timeLimit || 0);

        if (savedSession.completed) {
          setPhase("complete");
          if (!savedSession.feedback) {
            await loadFeedback();
          }
        } else if (savedSession.exitRequested) {
          await finalizeInterview();
        } else {
          setPhase("speaking");
        }
        return;
      }

      await startInterview();
    }

    void restoreOrStart();
  }, [finalizeInterview, loadFeedback, startInterview, threadId]);

  useEffect(() => {
    if (!messages.length || !threadId) {
      return;
    }
    try {
      window.sessionStorage.setItem(
        `interview-${threadId}`,
        JSON.stringify({
          messages,
          feedback,
          timeLimit,
          completed: phase === "complete",
          exitRequested: exitRequested.current,
        }),
      );
    } catch {
      console.error("Unable to save the interview session in this browser.");
    }
  }, [feedback, messages, phase, threadId, timeLimit]);

  const markExitRequested = useCallback(() => {
    if (exitRequested.current) {
      return false;
    }

    exitRequested.current = true;
    try {
      const storageKey = `interview-${threadId}`;
      const savedSession = JSON.parse(
        window.sessionStorage.getItem(storageKey) || "{}",
      );
      window.sessionStorage.setItem(
        storageKey,
        JSON.stringify({ ...savedSession, exitRequested: true }),
      );
    } catch (error) {
      console.error("Unable to mark the interview for automatic finalization.", error);
    }

    return true;
  }, [threadId]);

  const queueExitFinalization = useCallback(() => {
    const url = apiUrl("/end-interview");
    const body = new Blob([JSON.stringify({ threadId })], {
      type: "application/json",
    });
    let requestQueued = false;
    try {
      requestQueued =
        typeof navigator.sendBeacon === "function" &&
        navigator.sendBeacon(url, body);
    } catch (error) {
      console.error("Unable to queue the interview finalization request.", error);
    }

    if (!requestQueued) {
      void fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ threadId }),
        keepalive: true,
      }).catch((error) => {
        console.error("Unable to finalize the interview while leaving the page.", error);
      });
    }
  }, [threadId]);

  const stopSpeech = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    setAudioStatus("idle");
  }, []);

  const endOnExit = useCallback(() => {
    if (!threadId || phase === "complete") {
      return;
    }
    stopSpeech();
    if (!markExitRequested()) {
      return;
    }
    setPhase("ending");
    queueExitFinalization();
  }, [markExitRequested, phase, queueExitFinalization, stopSpeech, threadId]);

  useEffect(() => {
    function handleNavigationClick(event) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const link =
        event.target instanceof Element
          ? event.target.closest("a[href]")
          : null;
      if (!link || link.target === "_blank" || link.hasAttribute("download")) {
        return;
      }

      const destination = new URL(link.href, window.location.href);
      if (
        destination.origin !== window.location.origin ||
        destination.pathname !== window.location.pathname ||
        destination.search !== window.location.search
      ) {
        if (phase === "complete") {
          return;
        }

        event.preventDefault();
        event.stopImmediatePropagation();
        if (!markExitRequested()) {
          window.location.assign(destination.href);
          return;
        }

        stopSpeech();
        setPhase("ending");
        void axios
          .post(
            apiUrl("/end-interview"),
            { threadId },
            { timeout: 10000 },
          )
          .catch((error) => {
            console.error("Unable to finalize the interview before navigation.", error);
            queueExitFinalization();
          })
          .finally(() => {
            window.location.assign(destination.href);
          });
      }
    }

    function handlePopState() {
      const interviewPath = `/interview/${encodeURIComponent(threadId)}`;
      if (window.location.pathname === interviewPath) {
        if (exitRequested.current && phase !== "complete") {
          stopSpeech();
          void finalizeInterview();
        }
        return;
      }
      endOnExit();
    }

    function handlePageShow(event) {
      if (event.persisted && exitRequested.current) {
        stopSpeech();
        void finalizeInterview();
      }
    }

    document.addEventListener("click", handleNavigationClick, true);
    window.addEventListener("popstate", handlePopState);
    window.addEventListener("pagehide", endOnExit);
    window.addEventListener("beforeunload", endOnExit);
    window.addEventListener("pageshow", handlePageShow);

    return () => {
      document.removeEventListener("click", handleNavigationClick, true);
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("pagehide", endOnExit);
      window.removeEventListener("beforeunload", endOnExit);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [
    endOnExit,
    finalizeInterview,
    markExitRequested,
    phase,
    queueExitFinalization,
    router,
    stopSpeech,
    threadId,
  ]);

  useEffect(() => {
    const latestAssistantMessage = [...messages]
      .reverse()
      .find((message) => message.role === "assistant");
    if (
      exitRequested.current ||
      !latestAssistantMessage ||
      spokenMessageIds.current.has(latestAssistantMessage.id)
    ) {
      return;
    }

    spokenMessageIds.current.add(latestAssistantMessage.id);
    void speakMessage(latestAssistantMessage);
  }, [messages, speakMessage]);

  useEffect(() => {
    if (phase !== "ready" || remainingSeconds <= 0) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setRemainingSeconds((seconds) => Math.max(0, seconds - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, remainingSeconds]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, phase]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined;
    }

    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      return undefined;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((result) => result[0].transcript)
        .join(" ")
        .trim();
      setAnswer([voiceBase.current, transcript].filter(Boolean).join(" "));
    };
    recognition.onerror = (event) => {
      setIsListening(false);
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setVoiceError("Microphone access was blocked. Allow microphone access or type your answer.");
      } else if (event.error !== "aborted") {
        setVoiceError("Voice dictation stopped. You can continue by typing.");
      }
    };
    recognition.onend = () => setIsListening(false);
    recognitionRef.current = recognition;
    const supportTimer = window.setTimeout(() => setSpeechSupported(true), 0);

    return () => {
      window.clearTimeout(supportTimer);
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.stop();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audioUrl || !audio || exitRequested.current) {
      return;
    }

    audio.play()
      .then(() => setAudioStatus("playing"))
      .catch((error) => {
        if (error.name === "NotAllowedError") {
          setAudioStatus("blocked");
          return;
        }
        setAudioStatus("error");
        setAudioError("Priya's voice couldn't play.");
      });
  }, [audioUrl]);

  function enableAudio() {
    if (exitRequested.current) {
      return;
    }
    audioRef.current?.play()
      .then(() => setAudioStatus("playing"))
      .catch(() => {
        setAudioStatus("blocked");
      });
  }

  function handleAudioEnded() {
    setAudioStatus("idle");
    if (phase === "speaking" && !exitRequested.current) {
      answerStartedAt.current = Date.now();
      setRemainingSeconds(timeLimit);
      setPhase("ready");
    }
  }

  function continueWithoutVoice() {
    if (exitRequested.current) {
      return;
    }
    answerStartedAt.current = Date.now();
    setRemainingSeconds(timeLimit);
    setAudioStatus("idle");
    setPhase("ready");
  }

  async function submitAnswer(event) {
    event.preventDefault();
    const userAnswer = answer.trim();
    if (!userAnswer || phase !== "ready") {
      return;
    }

    setPhase("thinking");
    setInterviewError("");
    setVoiceError("");
    if (isListening) {
      recognitionRef.current?.stop();
    }

    const timeTakenSeconds = Math.max(
      0,
      Math.floor((Date.now() - answerStartedAt.current) / 1000),
    );

    try {
      const { data } = await axios.post(apiUrl("/continue"), {
        threadId,
        userMessage: userAnswer,
        time_taken_seconds: timeTakenSeconds,
      });
      setMessages((current) => [
        ...current,
        createMessage("user", userAnswer),
        createMessage("assistant", data.response_text),
      ]);
      setAnswer("");
      setTimeLimit(data.time);
      setRemainingSeconds(data.time);

      if (data.is_ended) {
        setPhase("complete");
        await loadFeedback();
      } else {
        setPhase("speaking");
      }
    } catch (error) {
      setInterviewError(
        await getErrorMessage(
          error,
          "Your answer wasn't sent. Please check your connection and try again.",
        ),
      );
      setPhase("ready");
    }
  }

  async function endInterview() {
    if (phase !== "ready" || !window.confirm("End this interview and prepare your feedback?")) {
      return;
    }

    await finalizeInterview();
  }

  function toggleDictation() {
    const recognition = recognitionRef.current;
    if (!recognition) {
      return;
    }

    setVoiceError("");
    if (isListening) {
      recognition.stop();
      setIsListening(false);
      return;
    }

    voiceBase.current = answer.trim();
    try {
      recognition.start();
      setIsListening(true);
    } catch {
      setVoiceError("Voice dictation couldn't start. Please try again or type your answer.");
    }
  }

  function handleAnswerKeyDown(event) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  const answeredCount = messages.filter((message) => message.role === "user").length;
  const progress = timeLimit
    ? Math.max(0, Math.min(100, (remainingSeconds / timeLimit) * 100))
    : 0;

  if (phase === "loading" && messages.length === 0) {
    return (
      <div className="interview-page">
        <audio
          aria-hidden="true"
          className="audio-playback"
          onEnded={handleAudioEnded}
          ref={audioRef}
          src={audioUrl || undefined}
        />
        <Header showNavigation={false} />
        <main className="interview-loading" aria-live="polite">
          <span aria-hidden="true" className="loading-spinner loading-spinner-dark" />
          <h1>Preparing your interview</h1>
          <p>Priya is getting your first question ready.</p>
        </main>
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="interview-page">
        <audio
          aria-hidden="true"
          className="audio-playback"
          onEnded={handleAudioEnded}
          ref={audioRef}
          src={audioUrl || undefined}
        />
        <Header showNavigation={false} />
        <main className="interview-error-page">
          <div className="error-symbol" aria-hidden="true">!</div>
          <h1>
            {messages.length > 0
              ? "We couldn't end your interview"
              : "We couldn't start your interview"}
          </h1>
          <p role="alert">{interviewError}</p>
          <div className="error-actions">
            <button
              className="primary-button"
              onClick={messages.length > 0 ? finalizeInterview : startInterview}
              type="button"
            >
              Try again
            </button>
            <button className="secondary-button" onClick={() => router.push("/home")} type="button">
              Back to setup
            </button>
          </div>
        </main>
      </div>
    );
  }

  if (phase === "complete") {
    return (
      <div className="interview-page">
        <audio
          aria-hidden="true"
          className="audio-playback"
          onEnded={handleAudioEnded}
          ref={audioRef}
          src={audioUrl || undefined}
        />
        <Header showNavigation={false} />
        <main className="completion-page">
          <div className="completion-mark" aria-hidden="true">✓</div>
          <p className="completion-kicker">SESSION COMPLETE</p>
          <h1>You showed up. That&apos;s a strong start.</h1>
          <p className="completion-intro">
            Take a moment to review your personalized coaching and choose one thing to practice next.
          </p>
          {audioStatus === "blocked" && (
            <button className="secondary-button audio-enable-button" onClick={enableAudio} type="button">
              Tap to hear Priya&apos;s last response
            </button>
          )}
          {audioError && <p className="audio-error" role="status">{audioError}</p>}

          <section aria-labelledby="feedback-title" className="feedback-card">
            <div className="feedback-heading">
              <span aria-hidden="true" className="feedback-sparkle">✳</span>
              <div>
                <p>YOUR INTERVIEW REVIEW</p>
                <h2 id="feedback-title">Feedback from Priya</h2>
              </div>
            </div>
            {feedbackLoading ? (
              <div aria-live="polite" className="feedback-loading">
                <span aria-hidden="true" className="loading-spinner loading-spinner-dark" />
                <span>Putting your feedback together…</span>
              </div>
            ) : feedbackError ? (
              <div className="feedback-error">
                <p role="alert">{feedbackError}</p>
                <button className="secondary-button" onClick={loadFeedback} type="button">
                  Try again
                </button>
              </div>
            ) : (
              <div className="feedback-copy">{feedback || "Your feedback will appear here when it is ready."}</div>
            )}
          </section>

          <details className="transcript-review">
            <summary>Review your conversation <span>{messages.filter((message) => message.role === "user").length} answers</span></summary>
            <div className="review-messages">
              {messages.map((message) => (
                <article className={`review-message review-message-${message.role}`} key={message.id}>
                  <span>{message.role === "assistant" ? "Priya" : "You"}</span>
                  {message.role === "assistant" ? (
                    <div aria-label="Priya's voice response" className="voice-waveform review-waveform" role="img">
                      {Array.from({ length: 11 }, (_, index) => <i key={index} />)}
                    </div>
                  ) : (
                    <p>{message.content}</p>
                  )}
                </article>
              ))}
            </div>
          </details>

          <button className="primary-button completion-button" onClick={() => router.push("/home")} type="button">
            Practice another interview <span aria-hidden="true">→</span>
          </button>
        </main>
      </div>
    );
  }

  return (
    <div className="interview-page">
      <audio
        aria-hidden="true"
        className="audio-playback"
        onEnded={handleAudioEnded}
        ref={audioRef}
        src={audioUrl || undefined}
      />
      <Header showNavigation={false} />
      <main className="interview-workspace">
        <div className="workspace-heading">
          <div>
            <div className="session-eyebrow">
              <span aria-hidden="true" className={`session-status-dot${phase === "thinking" ? " is-thinking" : phase === "speaking" ? " is-speaking" : ""}`} />
              {phase === "thinking"
                ? "Priya is thinking"
                : phase === "speaking"
                  ? "Priya is speaking"
                  : "LIVE PRACTICE"}
            </div>
            <h1>Your mock interview</h1>
            <p>Take a breath, think it through, and answer in your own words.</p>
          </div>
          <div className="session-count">
            <span>QUESTION</span>
            <strong>{String(answeredCount + 1).padStart(2, "0")}</strong>
          </div>
        </div>

        {storageWarning && (
          <p className="storage-warning" role="status">
            This browser couldn&apos;t save your session locally. Keep this tab open while you practice.
          </p>
        )}

        <div className="interview-columns">
          <section aria-label="Interview conversation" className="conversation-card">
            <div className="conversation-topline">
              <div className="interviewer-identity">
                <span aria-hidden="true" className="interviewer-avatar">
                  <span />
                  <span />
                  <span />
                  <span />
                </span>
                <div>
                  <strong>Priya</strong>
                  <span>Your AI interviewer</span>
                </div>
              </div>
              <span className="conversation-label">CONVERSATION</span>
            </div>

            <div aria-live="polite" aria-relevant="additions" className="transcript" role="log">
              {messages.map((message) => (
                <article
                  className={`message message-${message.role}`}
                  key={message.id}
                >
                  {message.role === "assistant" && (
                    <span aria-hidden="true" className="message-avatar">P</span>
                  )}
                  <div className="message-content">
                    {message.role === "assistant" ? (
                      <>
                        <div className="message-label">Priya</div>
                        <div
                          aria-label={
                            message.id === messages[messages.length - 1]?.id &&
                            audioStatus === "loading"
                              ? "Preparing Priya's voice"
                              : "Priya's voice response"
                          }
                          className={`voice-waveform${message.id === messages[messages.length - 1]?.id && ["loading", "playing"].includes(audioStatus) ? " is-active" : ""}`}
                          role="img"
                        >
                          {Array.from({ length: 17 }, (_, index) => <i key={index} />)}
                        </div>
                        {message.id === messages[messages.length - 1]?.id &&
                          audioStatus === "blocked" && (
                            <button className="audio-enable-inline" onClick={enableAudio} type="button">
                              Tap to hear Priya
                            </button>
                          )}
                      </>
                    ) : (
                      <>
                        <div className="message-label">You</div>
                        <p>{message.content}</p>
                      </>
                    )}
                  </div>
                </article>
              ))}
              {phase === "thinking" && (
                <div aria-label="Priya is preparing a response" className="thinking-row">
                  <span aria-hidden="true" className="thinking-dots"><i /><i /><i /></span>
                  <span>Priya is preparing your next question</span>
                </div>
              )}
              <div ref={transcriptEndRef} />
            </div>

            {audioError && (
              <div className="inline-error audio-fallback" role="status">
                <span>{audioError}</span>
                {phase === "speaking" && (
                  <button className="audio-enable-inline" onClick={continueWithoutVoice} type="button">
                    Continue without voice
                  </button>
                )}
              </div>
            )}

            <form className="answer-composer" onSubmit={submitAnswer}>
              <label htmlFor="candidate-answer">Your answer</label>
              <textarea
                id="candidate-answer"
                maxLength={10000}
                onChange={(event) => setAnswer(event.target.value)}
                onKeyDown={handleAnswerKeyDown}
                placeholder="Take your time. What would you say?"
                value={answer}
              />
              <div className="composer-bottom">
                <div className="composer-tools">
                  <button
                    aria-pressed={isListening}
                    className={`dictation-button${isListening ? " is-listening" : ""}`}
                    disabled={!speechSupported || phase !== "ready"}
                    onClick={toggleDictation}
                    title={
                      speechSupported
                        ? "Use voice dictation"
                        : "Voice dictation is not supported in this browser"
                    }
                    type="button"
                  >
                    <span aria-hidden="true">{isListening ? "■" : "●"}</span>
                    {isListening ? "Stop dictation" : "Use voice"}
                  </button>
                  <span className="keyboard-hint">Ctrl + Enter to send</span>
                </div>
                <span className="character-count">{answer.length.toLocaleString()} / 10,000</span>
              </div>
              {voiceError && <p className="inline-error voice-error" role="alert">{voiceError}</p>}
              {interviewError && <p className="inline-error" role="alert">{interviewError}</p>}
              {remainingSeconds === 0 && phase === "ready" && (
                <p className="time-expired-note" role="status">
                  Your suggested time is up. You can still submit when you&apos;re ready.
                </p>
              )}
              <div className="composer-actions">
                <span className="dictation-note">Voice dictation is optional. Your answer is sent when you submit.</span>
                <button
                  className="primary-button send-button"
                  disabled={!answer.trim() || phase !== "ready"}
                  type="submit"
                >
                  {phase === "thinking" ? "Sending…" : "Send answer"}
                  <span aria-hidden="true">↑</span>
                </button>
              </div>
            </form>
          </section>

          <aside aria-label="Interview controls and guidance" className="interview-sidebar">
            <section aria-labelledby="timer-title" className="timer-card">
              <div className="sidebar-card-heading">
                <span aria-hidden="true" className="sidebar-icon">◷</span>
                <h2 id="timer-title">Answer time</h2>
              </div>
              <div
                aria-label={`${formatTime(remainingSeconds)} remaining`}
                className={`timer-display${remainingSeconds <= 60 ? " timer-warning" : ""}`}
              >
                {formatTime(remainingSeconds)}
              </div>
              <div
                aria-label="Suggested answer time remaining"
                className="timer-track"
                role="progressbar"
                aria-valuemax={timeLimit}
                aria-valuemin={0}
                aria-valuenow={remainingSeconds}
              >
                <span style={{ width: `${progress}%` }} />
              </div>
              <p>
                {phase === "speaking"
                  ? "Timer starts after Priya finishes speaking"
                  : remainingSeconds > 0
                    ? "Suggested time for this answer"
                    : "No rush — finish your thought"}
              </p>
            </section>

            <section aria-labelledby="tips-title" className="tips-card">
              <div className="sidebar-card-heading">
                <span aria-hidden="true" className="sidebar-icon tips-icon">✳</span>
                <h2 id="tips-title">A few reminders</h2>
              </div>
              <ul>
                <li><span aria-hidden="true">✓</span> One question at a time</li>
                <li><span aria-hidden="true">✓</span> Speak naturally, not perfectly</li>
                <li><span aria-hidden="true">✓</span> Add examples when you can</li>
              </ul>
              <div className="gentle-reminder">
                <span aria-hidden="true">“</span>
                <p>This is practice, not a test. Give yourself room to think.</p>
              </div>
            </section>

            <div className="session-notice">
              <span aria-hidden="true">i</span>
              <p>Your answers are used to generate feedback for this session.</p>
            </div>

            <button
              className="end-interview-button"
              disabled={phase !== "ready"}
              onClick={endInterview}
              type="button"
            >
              End interview
            </button>
          </aside>
        </div>
      </main>
    </div>
  );
}
