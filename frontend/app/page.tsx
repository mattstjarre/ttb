"use client";

import { useRef, useState } from "react";
import ApplicationForm from "./components/ApplicationForm";
import Results from "./components/Results";
import Gate from "./components/Gate";
import { verifyApplication } from "./lib/api";
import { prepareImage } from "./lib/image";
import { SAMPLE_APPLICATIONS, SampleApplication } from "./lib/samples";
import { isProvidingApplication, missingRequired, validationErrors, FIELD_LABELS } from "./lib/requirements";
import type { Application, PreparedImage, VerifyResult } from "./lib/types";

const BEV_LABEL: Record<string, string> = {
  distilled_spirits: "Spirits",
  wine: "Wine",
  beer: "Beer",
};

export default function Home() {
  const [images, setImages] = useState<PreparedImage[]>([]);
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
      const prepared = await Promise.all(
        s.images.map(async (src, i) => {
          const res = await fetch(src);
          const blob = await res.blob();
          return prepareImage(new File([blob], `${s.id}-${i}.png`, { type: "image/png" }));
        })
      );
      setImages(prepared);
      setApplication(s.application as Application);
      setSourceName(s.name);
    } catch {
      setError("Could not load that application.");
    } finally {
      setBusy(false);
    }
  }

  async function uploadOwn(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const prepared = await Promise.all(Array.from(files).slice(0, 5).map((f) => prepareImage(f)));
      setImages(prepared);
      setApplication({ beverageType: "distilled_spirits" });
      setSourceName(prepared.length > 1 ? `${prepared.length} uploaded labels` : "Uploaded label");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read those files.");
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setImages([]);
    setApplication({});
    setResult(null);
    setError("");
    setSourceName("");
  }

  function cleanApplication(a: Application): Application {
    const out: Application = {};
    for (const [k, v] of Object.entries(a)) {
      if (k === "beverageType" || k === "imported") continue;
      if (typeof v === "string" && v.trim()) (out as Record<string, string>)[k] = v.trim();
    }
    if (Object.keys(out).length) {
      out.beverageType = a.beverageType;
      if (a.imported) out.imported = true; // drives importer-aware labels/reasons
    }
    return out;
  }

  // If the agent is providing an application, it must be complete and valid
  // before we spend a verification call. A blank application = regulatory-only.
  const providing = isProvidingApplication(application);
  const missing = providing ? missingRequired(application) : [];
  const invalid = providing ? validationErrors(application) : [];
  const incomplete = missing.length > 0 || invalid.length > 0;

  async function onVerify() {
    if (!images.length || incomplete) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const app = cleanApplication(application);
      const res = await verifyApplication(
        images.map((i) => ({ base64: i.base64, mimeType: i.mimeType })),
        Object.keys(app).length ? app : null
      );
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
            Pull up an application — its label artwork (front, back, neck) and the values the
            applicant claimed — and confirm they agree and meet TTB labeling requirements.
          </p>
        </div>

        {images.length === 0 ? (
          <div className="card">
            <div className="card-step">
              <span className="step-num">1</span>
              <h2>Pull up an application</h2>
            </div>
            <p className="hint">Pick one of the sample applications, or upload your own label(s).</p>

            <div className="sample-grid">
              {SAMPLE_APPLICATIONS.map((s) => (
                <button key={s.id} className="sample-card" onClick={() => pickSample(s)} disabled={busy} type="button">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.images[0]} alt="" />
                  <div className="s-meta">
                    <span className="s-badges">
                      <span className="s-bev">
                        {BEV_LABEL[s.beverageType]}
                        {s.images.length > 1 ? ` · ${s.images.length} images` : ""}
                      </span>
                      {s.real && <span className="s-real">📷 Real photo</span>}
                    </span>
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
              {busy ? "Loading…" : "Upload your own label(s)"}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*,application/pdf"
              multiple
              hidden
              onChange={(e) => uploadOwn(e.target.files)}
            />
            {error && (
              <div className="error-box" style={{ marginTop: 16 }} role="alert">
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

                <div className="preview-set">
                  {images.map((img, i) => (
                    <div className="preview" key={i}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={img.previewUrl} alt={`Label image ${i + 1}`} />
                      {images.length > 1 && <span className="img-tag">{i + 1}</span>}
                    </div>
                  ))}
                </div>

                <div style={{ height: 18 }} />
                <ApplicationForm value={application} onChange={setApplication} />

                <div style={{ height: 18 }} />
                <button className="btn btn-primary btn-block" disabled={loading || incomplete} onClick={onVerify} type="button">
                  {loading ? "Verifying…" : "Verify against application"}
                </button>
                {invalid.length > 0 && (
                  <div className="banner-note banner-note-err" style={{ marginTop: 12 }}>
                    {invalid.join(" ")}
                  </div>
                )}
                {missing.length > 0 && (
                  <div className="banner-note" style={{ marginTop: 12 }}>
                    Complete the application to verify — missing:{" "}
                    <b>{missing.map((k) => FIELD_LABELS[k]).join(", ")}</b>. Or clear the fields to check
                    TTB requirements only.
                  </div>
                )}
                {error && (
                  <div className="error-box" style={{ marginTop: 16 }} role="alert">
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
                    <div>Reading {images.length > 1 ? `${images.length} labels` : "the label"} and checking requirements…</div>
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
