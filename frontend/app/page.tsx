"use client";

import { useRef, useState } from "react";
import ApplicationForm from "./components/ApplicationForm";
import Results from "./components/Results";
import Gate from "./components/Gate";
import { verifyLabel } from "./lib/api";
import { prepareImage } from "./lib/image";
import { SAMPLE_APPLICATIONS, SampleApplication } from "./lib/samples";
import type { Application, PreparedImage, VerifyResult } from "./lib/types";

const BEV_LABEL: Record<string, string> = {
  distilled_spirits: "Spirits",
  wine: "Wine",
  beer: "Beer",
};

export default function Home() {
  const [image, setImage] = useState<PreparedImage | null>(null);
  const [application, setApplication] = useState<Application>({});
  const [sourceName, setSourceName] = useState("");
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function pickSample(s: SampleApplication) {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const res = await fetch(s.image);
      const blob = await res.blob();
      const img = await prepareImage(new File([blob], `${s.id}.png`, { type: "image/png" }));
      setImage(img);
      setApplication(s.application as Application);
      setSourceName(s.name);
    } catch {
      setError("Could not load that application.");
    } finally {
      setBusy(false);
    }
  }

  async function uploadOwn(file?: File) {
    if (!file) return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const img = await prepareImage(file);
      setImage(img);
      setApplication({ beverageType: "distilled_spirits" });
      setSourceName("Uploaded label");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read that file.");
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setImage(null);
    setApplication({});
    setResult(null);
    setError("");
    setSourceName("");
  }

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
    <Gate>
      <div className="container">
        <div className="page-intro">
          <h1>Review a label application</h1>
          <p>
            Pull up an application — its label artwork and the values the applicant claimed — and
            confirm they agree and meet TTB labeling requirements.
          </p>
        </div>

        {!image ? (
          <div className="card">
            <div className="card-step">
              <span className="step-num">1</span>
              <h2>Pull up an application</h2>
            </div>
            <p className="hint">Pick one of the sample applications, or upload your own label.</p>

            <div className="sample-grid">
              {SAMPLE_APPLICATIONS.map((s) => (
                <button key={s.id} className="sample-card" onClick={() => pickSample(s)} disabled={busy} type="button">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.image} alt="" />
                  <div className="s-meta">
                    <span className="s-bev">{BEV_LABEL[s.beverageType]}</span>
                    <div className="s-name">{s.name}</div>
                    <div className="s-note">{s.note}</div>
                  </div>
                </button>
              ))}
            </div>

            <div className="or-divider">
              <span>or</span>
            </div>

            <button className="btn btn-outline btn-block" onClick={() => fileRef.current?.click()} disabled={busy} type="button">
              {busy ? "Loading…" : "Upload your own label"}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*,application/pdf"
              hidden
              onChange={(e) => uploadOwn(e.target.files?.[0])}
            />
            {error && (
              <div className="error-box" style={{ marginTop: 16 }}>
                {error}
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="toolbar">
              <div>
                <span style={{ color: "var(--ink-muted)" }}>Reviewing:</span> <b>{sourceName}</b>
              </div>
              <span className="spacer" />
              <button className="btn btn-outline btn-sm" onClick={reset} type="button">
                ← Choose another application
              </button>
            </div>

            <div className="grid-2">
              <div className="card">
                <div className="card-step">
                  <span className="step-num">2</span>
                  <h2>Application</h2>
                </div>
                <div className="preview">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={image.previewUrl} alt="Label artwork" />
                </div>

                <div style={{ height: 18 }} />
                <ApplicationForm value={application} onChange={setApplication} />

                <div style={{ height: 18 }} />
                <button className="btn btn-primary btn-block" disabled={loading} onClick={onVerify} type="button">
                  {loading ? "Verifying…" : "Verify against application"}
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
                    <div>Press &ldquo;Verify&rdquo; to check this application.</div>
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
          </>
        )}
      </div>
    </Gate>
  );
}
