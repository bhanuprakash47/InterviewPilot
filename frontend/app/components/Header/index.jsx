import Link from "next/link";
import "./index.css";

export default function Header({ showNavigation = true }) {
  return (
    <header className="site-header">
      <div className="header-inner">
        <Link aria-label="InterviewPilot home" className="brand" href="/home">
          <span aria-hidden="true" className="brand-mark">
            <span />
            <span />
            <span />
            <span />
          </span>
          <span>interview<span className="brand-accent">pilot</span></span>
        </Link>

        {showNavigation && (
          <nav aria-label="Main navigation" className="header-navigation">
            <a href="/home#how-it-works">How it works</a>
            <a className="header-cta" href="/home#start-form">
              Start practicing <span aria-hidden="true">↗</span>
            </a>
          </nav>
        )}
      </div>
    </header>
  );
}