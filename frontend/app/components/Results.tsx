"use client";

import type { FieldResult, Status, VerifyResult } from "../lib/types";

export function StatusBadge({ status }: { status: Status | "unreadable" }) {
  if (status === "unreadable") {
    return (
      <span className="badge warn">
        <span className="dot" aria-hidden />
        Unreadable
      </span>
    );
  }
  const text = status === "pass" ? "Pass" : status === "warn" ? "Review" : "Fail";
  return (
    <span className={`badge ${status}`}>
      <span className="dot" aria-hidden />
      {text}
    </span>
  );
}

const ROLLUP: Record<Status, { icon: string; title: string; body: string }> = {
  pass: { icon: "✓", title: "Recommend: approve", body: "Every checked field matches and all required elements are present and correctly formatted." },
  warn: { icon: "!", title: "Recommend: agent review", body: "Most checks passed, but one or more items should be confirmed by an agent before approval." },
  fail: { icon: "✕", title: "Recommend: return for correction", body: "One or more checks failed. See the flagged items below." },
};

function Row({ f }: { f: FieldResult }) {
  return (
    <div className="row">
      <StatusBadge status={f.status} />
      <div className="r-main">
        <div className="r-label">
          {f.label}
          {f.judged && <span className="judged-tag" title="Resolved by a second-opinion model check">⚖ second-opinion check</span>}
        </div>
        <div className="r-reason">{f.reason}</div>
        {(f.extracted != null || f.expected != null) && (
          <div className="r-values">
            {f.extracted != null && (
              <span>
                <span className="k">On label:</span> <b>{f.extracted || "—"}</b>
              </span>
            )}
            {f.expected != null && (
              <span>
                <span className="k">Application:</span> <b>{f.expected}</b>
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Group({ title, desc, items }: { title: string; desc: string; items: FieldResult[] }) {
  if (!items.length) return null;
  return (
    <div className="result-group">
      <div className="group-head">
        <h3>{title}</h3>
        <span className="desc">{desc}</span>
      </div>
      {items.map((f, i) => (
        <Row key={`${f.field}-${i}`} f={f} />
      ))}
    </div>
  );
}

export default function Results({ result }: { result: VerifyResult }) {
  if (result.unreadable) {
    return (
      <div className="alert warn" role="status">
        <span className="a-icon" aria-hidden>!</span>
        <div>
          <h2>Couldn&rsquo;t read this label</h2>
          <p>{result.message || "Please upload a clearer image."}</p>
        </div>
      </div>
    );
  }
  const r = ROLLUP[result.overall as Status];
  const warning = result.extraction?.fields?.governmentWarning as
    | { text?: string }
    | undefined;
  const quality = result.imageQuality;
  const imageCount = result.imageCount || 1;
  const warnSrc =
    imageCount > 1 && result.fieldSources?.governmentWarning != null
      ? ` (found on image ${result.fieldSources.governmentWarning + 1})`
      : "";

  // Escalation transparency: when a field needed a second-opinion model call, surface
  // the latency split and name the field — so a >5s run reads as the rare judgment
  // path it is, not a generic miss of the 5-second target.
  const escMs = result.usage?.escalation?.latencyMs || 0;
  const totalS = result.latencyMs / 1000;
  const readS = Math.max(0, result.latencyMs - escMs) / 1000;
  const escS = escMs / 1000;
  const judgedFields = result.dimensions.match.filter((f) => f.judged).map((f) => f.label);
  const escalated = (result.escalations?.length || 0) > 0;

  return (
    <div>
      <div className={`alert ${result.overall}`} role="status">
        <span className="a-icon" aria-hidden>{r.icon}</span>
        <div>
          <h2>{r.title}</h2>
          <p>{r.body}</p>
        </div>
      </div>

      {quality && !quality.legible && (
        <div className="banner-note">
          Image quality may be limited{quality.issues?.length ? ` (${quality.issues.join(", ")})` : ""}.
          Consider a clearer photo for the most reliable read.
        </div>
      )}

      <Group title="Application match" desc="label vs. claimed values" items={result.dimensions.match} />
      <Group
        title="TTB labeling checks"
        desc="Government Warning, required elements & standards of fill — not a full compliance review"
        items={result.dimensions.regulatory}
      />

      {warning?.text && (
        <div className="result-group">
          <div className="group-head">
            <h3>Government warning, as read</h3>
            {warnSrc && <span className="desc">{warnSrc.trim()}</span>}
          </div>
          <div className="warning-quote">{warning.text}</div>
        </div>
      )}

      <div className="meta-line">
        <span>
          Read in <b>{totalS.toFixed(1)}s</b>
          {escalated && escMs > 0 ? ` (${readS.toFixed(1)}s read + ${escS.toFixed(1)}s judgment)` : ""}
        </span>
        <span>Model cost <b>${result.usage.totalCostUsd.toFixed(4)}</b></span>
        <span>Extractor <b>{shortModel(result.usage.extract.model)}</b></span>
        {imageCount > 1 && <span>Across <b>{imageCount}</b> images</span>}
      </div>

      {escalated && (
        <div className="escalation-note" role="note">
          <span className="ec-icon" aria-hidden>⚖</span>
          <span>
            <b>Why this took {totalS.toFixed(1)}s:</b>{" "}
            {judgedFields.length
              ? `the ${judgedFields.join(" and ")} ${judgedFields.length > 1 ? "values were" : "value was"} ambiguous, so ${
                  judgedFields.length > 1 ? "they were" : "it was"
                } escalated to a second-opinion model check (Claude Haiku)`
              : "an ambiguous value was escalated to a second-opinion model check (Claude Haiku)"}
            {escMs > 0 ? `, which added ~${escS.toFixed(1)}s` : ""}. Most labels skip this step and
            finish in ~3s, within the 5-second target — escalation runs only on genuinely ambiguous
            fields (here, ~11% of labels).
          </span>
        </div>
      )}
    </div>
  );
}

function shortModel(id: string) {
  if (id.includes("nova-lite")) return "Nova Lite";
  if (id.includes("haiku")) return "Claude Haiku";
  if (id.includes("sonnet")) return "Claude Sonnet";
  return id;
}
