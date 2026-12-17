import { Suspense } from "react";
import Header from "../../components/Header";
import InterviewClient from "./InterviewClient";

async function InterviewContent({ params }) {
  const { threadId } = await params;
  return <InterviewClient threadId={threadId} />;
}

function InterviewFallback() {
  return (
    <div className="interview-page">
      <Header showNavigation={false} />
      <main aria-live="polite" className="interview-loading">
        <span aria-hidden="true" className="loading-spinner loading-spinner-dark" />
        <h1>Preparing your interview</h1>
        <p>Priya is getting your first question ready.</p>
      </main>
    </div>
  );
}

export default function InterviewPage({ params }) {
  return (
    <Suspense fallback={<InterviewFallback />}>
      <InterviewContent params={params} />
    </Suspense>
  );
}