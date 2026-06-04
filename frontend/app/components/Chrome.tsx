"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function GovBanner() {
  return (
    <div className="gov-banner">
      <div className="container">
        <span className="flag" aria-hidden />
        <span>
          A prototype demonstration in the style of an official United States government website
        </span>
      </div>
    </div>
  );
}

export function SiteHeader() {
  const path = usePathname() || "/";
  const isBatch = path.startsWith("/batch");
  return (
    <header className="masthead">
      <div className="container">
        <Link href="/" className="emblem" aria-label="TTB home" style={{ textDecoration: "none" }}>
          TTB
        </Link>
        <div className="wordmark">
          <span className="agency">Alcohol &amp; Tobacco Tax and Trade Bureau</span>
          <span className="app-title">Label Verification</span>
        </div>
        <span className="spacer" />
        <span className="tag-prototype" title="This is a non-production prototype">
          ● Prototype
        </span>
        <nav aria-label="Primary">
          <Link href="/" className={!isBatch ? "active" : ""} aria-current={!isBatch ? "page" : undefined}>
            Review
          </Link>
          <Link href="/batch/" className={isBatch ? "active" : ""} aria-current={isBatch ? "page" : undefined}>
            Batch triage
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container">
        <div className="foot-top">
          <span className="emblem" aria-hidden>TTB</span>
          <span className="foot-title">Label Verification &mdash; Prototype</span>
        </div>
        <p>
          Checks alcohol beverage labels against application data and TTB labeling requirements,
          including the Government Health Warning (27 CFR 16.21).
        </p>
        <p className="disclaimer">
          This is an independently built prototype for demonstration and evaluation. It is not an
          official website of the U.S. government, is not affiliated with or endorsed by the Alcohol
          and Tobacco Tax and Trade Bureau or the Department of the Treasury, and does not store
          sensitive information. Results are advisory and do not constitute a label approval.
        </p>
      </div>
    </footer>
  );
}
