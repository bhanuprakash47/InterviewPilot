"use client";

import { useState } from "react";
import axios from "axios";
import Header from "../components/Header";
import { apiUrl, getApiErrorMessage } from "../lib/api";
import "./index.css";

const difficulties = ["Beginner", "Intermediate", "Advanced"];

export default function Home() {
  const [form, setForm] = useState({
    username: "",
    email: "",
    role: "",
    difficulty: "Intermediate",
  });
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  function updateField(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function onSubmitForm(event) {
    event.preventDefault();
    setErrorMessage("");
    setIsSubmitting(true);

    try {
      const { data } = await axios.post(apiUrl("/start-interview"), form);
      if (!data.is_started || !data.thread_id) {
        throw new Error("The interview could not be started. Please try again.");
      }
      setIsSubmitting(false);
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      const interviewUrl = new URL(
        `/interview/${encodeURIComponent(data.thread_id)}`,
        window.location.origin,
      );
      window.location.assign(interviewUrl.href);
    } catch (error) {
      setErrorMessage(
        await getApiErrorMessage(
          error,
          "We couldn't connect to the interview service. Check your connection and try again.",
        ),
      );
      setIsSubmitting(false);
    }
  }

  return (
    <div className="home-page">
      <Header />
      <main>
        <section aria-labelledby="hero-title" className="hero-section">
          <div className="hero-content">
            <div className="eyebrow">
              <span aria-hidden="true" className="eyebrow-dot" />
              A calmer way to get interview-ready
            </div>
            <h1 id="hero-title">
              Your next interview
              <br />
              <span>starts here.</span>
            </h1>
            <p className="hero-copy">
              Build confidence one answer at a time. Practice with Priya, an AI
              interviewer who adapts to your role and gives you thoughtful,
              useful feedback.
            </p>
            <div className="hero-points">
              <div>
                <span aria-hidden="true" className="point-check">✓</span>
                Questions tailored to your role
              </div>
              <div>
                <span aria-hidden="true" className="point-check">✓</span>
                Speak or type, at your own pace
              </div>
              <div>
                <span aria-hidden="true" className="point-check">✓</span>
                Clear feedback when you finish
              </div>
            </div>
            <div aria-label="Interview experience" className="hero-social-proof">
              <div aria-hidden="true" className="avatar-stack">
                <span>J</span>
                <span>M</span>
                <span>A</span>
              </div>
              <p><strong>Practice makes progress.</strong><br />Start with one question today.</p>
            </div>
          </div>

          <section aria-labelledby="form-title" className="setup-card" id="start-form">
            <div className="card-kicker">
              <span>01</span>
              YOUR PRACTICE SESSION
            </div>
            <h2 id="form-title">Let&apos;s get you set up</h2>
            <p className="form-intro">A few details help Priya make this feel like your interview.</p>

            <form className="setup-form" onSubmit={onSubmitForm}>
              <div className="field-row">
                <label className="form-field">
                  <span>Your name</span>
                  <input
                    autoComplete="name"
                    maxLength={120}
                    name="username"
                    onChange={updateField}
                    placeholder="e.g. Alex Morgan"
                    required
                    value={form.username}
                  />
                </label>
                <label className="form-field">
                  <span>Email address</span>
                  <input
                    autoComplete="email"
                    maxLength={254}
                    name="email"
                    onChange={updateField}
                    placeholder="alex@example.com"
                    required
                    type="email"
                    value={form.email}
                  />
                </label>
              </div>

              <label className="form-field">
                <span>Role you&apos;re interviewing for</span>
                <input
                  autoComplete="organization-title"
                  maxLength={120}
                  name="role"
                  onChange={updateField}
                  placeholder="e.g. Product Designer"
                  required
                  value={form.role}
                />
              </label>

              <fieldset className="difficulty-field">
                <legend>Your experience level</legend>
                <div className="difficulty-options">
                  {difficulties.map((difficulty) => (
                    <label
                      className={`difficulty-option${form.difficulty === difficulty ? " is-selected" : ""}`}
                      key={difficulty}
                    >
                      <input
                        checked={form.difficulty === difficulty}
                        name="difficulty"
                        onChange={updateField}
                        type="radio"
                        value={difficulty}
                      />
                      <span>{difficulty}</span>
                    </label>
                  ))}
                </div>
                <p className="field-hint">Priya will adapt as she learns more about your background.</p>
              </fieldset>

              {errorMessage && (
                <p aria-live="polite" className="form-error" role="alert">
                  <span aria-hidden="true">!</span>
                  {errorMessage}
                </p>
              )}

              <button className="primary-button setup-submit" disabled={isSubmitting} type="submit">
                {isSubmitting ? (
                  <>
                    <span aria-hidden="true" className="button-spinner" />
                    Preparing your session…
                  </>
                ) : (
                  <>
                    Start my interview
                    <span aria-hidden="true">→</span>
                  </>
                )}
              </button>
              <p className="privacy-note">
                Your interview answers are processed to generate your personalized feedback.
              </p>
            </form>
          </section>

          <span aria-hidden="true" className="hero-orbit hero-orbit-one" />
          <span aria-hidden="true" className="hero-orbit hero-orbit-two" />
        </section>

        <section aria-labelledby="steps-title" className="steps-section" id="how-it-works">
          <div className="steps-heading">
            <span className="section-label">A LITTLE PRACTICE, A LOT MORE CONFIDENCE</span>
            <h2 id="steps-title">Your practice, made personal.</h2>
          </div>
          <div className="steps-grid">
            <article className="step-card">
              <span aria-hidden="true" className="step-number">01</span>
              <div aria-hidden="true" className="step-icon step-icon-violet">✳</div>
              <h3>Make it yours</h3>
              <p>Share the role and experience level you want to practice for.</p>
            </article>
            <article className="step-card">
              <span aria-hidden="true" className="step-number">02</span>
              <div aria-hidden="true" className="step-icon step-icon-peach">◖</div>
              <h3>Find your rhythm</h3>
              <p>Talk through thoughtful questions or type your answer instead.</p>
            </article>
            <article className="step-card">
              <span aria-hidden="true" className="step-number">03</span>
              <div aria-hidden="true" className="step-icon step-icon-mint">↗</div>
              <h3>Leave with a plan</h3>
              <p>Get specific coaching on what you did well and what to work on.</p>
            </article>
          </div>
        </section>
      </main>
      <footer className="site-footer">
        <span>InterviewPilot</span>
        <span>Small steps. Stronger interviews.</span>
      </footer>
    </div>
  );
}