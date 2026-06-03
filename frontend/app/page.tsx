"use client";

import { useEffect, useState } from "react";
import Upload from "./components/Upload";
import ApplicationForm from "./components/ApplicationForm";
import Results from "./components/Results";
import { verifyLabel, apiConfigured, getConfig, hasToken } from "./lib/api";
import type { Application, PreparedImage, VerifyResult } from "./lib/types";

export default function Home() {
  const [image, setImage] = useState<PreparedImage | null>(null);
  const [application, setApplication] = useState<Application>({ beverageType: "distilled_spirits" });
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [authMode, setAuthMode] = useState<string | null>(null);

  useEffect(() => {
    getConfig()
      .then((c) => setAuthMode(c.authMode))
      .catch(() => {});
  }, []);

  const needsAccess = authMode === "platform" && !hasToken();

  function cleanApplication(a: Application): Application {
    const out: Application = {};
    for (const [k, v] of Object.entries(a)) {
      if (k === "beverageType") continue;
      if (typeof v === "string" && v.trim()) (out as Record<string, string>)[k] = v.trim();
    }
    if (Object.keys(out).length) out.beverageType = a.beverageType;
    return out;
  }

  async function onVerify() {
    if (!image) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const app = cleanApplication(application);
      const res = await verifyLabel(image.base64, image.mimeType, Object.keys(app).length ? app : null);
      setResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Verification failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="container">
      <div className="page-intro">
        <h1>Verify a label</h1>
        <p>
          Upload a label image and, optionally, the values from the application. We&rsquo;ll read the
          label and check it against those values and TTB labeling requirements.
        </p>
      </div>

      {!apiConfigured && (
        <div className="banner-note">
          Heads up: this build has no API endpoint configured, so verification won&rsquo;t run. (Set
          <code> NEXT_PUBLIC_API_URL</code> at build time.)
        </div>
      )}

      {needsAccess && (
        <div className="banner-note">
          This tool requires access. Open the <b>guest link</b> you were given to sign in, then
          return here.
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <div className="card-step">
            <span className="step-num">1</span>
            <h2>Add the label</h2>
          </div>
          <Upload image={image} onImage={setImage} onError={setError} />

          <div style={{ height: 20 }} />

          <div className="card-step">
            <span className="step-num">2</span>
            <h2>Add application details</h2>
          </div>
          <ApplicationForm value={application} onChange={setApplication} />

          <div style={{ height: 20 }} />
          <button
            className="btn btn-primary btn-block"
            disabled={!image || loading}
            onClick={onVerify}
            type="button"
          >
            {loading ? "Verifying…" : "Verify label"}
          </button>
          {error && (
            <div className="error-box" style={{ marginTop: 16 }}>
              {error}
            </div>
          )}
        </div>

        <div className="card" aria-live="polite">
          {!result && !loading && (
            <div className="loading" style={{ color: "var(--ink-muted)" }}>
              <div style={{ fontSize: "2.4rem" }} aria-hidden>📋</div>
              <div>Results will appear here once you verify a label.</div>
            </div>
          )}
          {loading && (
            <div className="loading">
              <div className="spinner" aria-hidden />
              <div>Reading the label and checking requirements…</div>
            </div>
          )}
          {result && !loading && <Results result={result} />}
        </div>
      </div>
    </div>
  );
}
