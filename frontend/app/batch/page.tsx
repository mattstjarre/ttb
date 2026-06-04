"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { prepareImage } from "../lib/image";
import { verifyApplication } from "../lib/api";
import { StatusBadge } from "../components/Results";
import Gate from "../components/Gate";
import type { PreparedImage, Status, VerifyResult } from "../lib/types";

type ItemState = "queued" | "reading" | "verifying" | "done" | "error" | "canceled";
interface Item {
  id: number;
  fileName: string;
  previewUrl?: string;
  state: ItemState;
  result?: VerifyResult;
  error?: string;
}

const CONCURRENCY = 3; // gentle on the Bedrock rate quota
const MAX_BATCH = 300; // matches the peak-season ceiling; larger dumps use the async pipeline

const STATUS_RANK: Record<string, number> = { unreadable: 0, fail: 0, warn: 1, pass: 2 };

export default function BatchPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const idRef = useRef(0);
  const cancelRef = useRef(false);

  const done = items.filter((i) => i.state === "done" || i.state === "error").length;
  const flagged = items.filter((i) => i.result && i.result.overall !== "pass").length;
  const cleared = items.filter((i) => i.result?.overall === "pass").length;
  const needsReview = items.filter((i) => (i.result && i.result.overall !== "pass") || i.state === "error").length;

  function patch(id: number, patch: Partial<Item>) {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    let incoming = Array.from(files);
    if (incoming.length > MAX_BATCH) {
      setNotice(
        `This screen processes up to ${MAX_BATCH} labels at a time — the first ${MAX_BATCH} of ${incoming.length} were queued. ` +
          `For larger peak-season dumps, the async pipeline (S3 → SQS → concurrency-capped workers) is the production path.`
      );
      incoming = incoming.slice(0, MAX_BATCH);
    } else {
      setNotice("");
    }
    const fresh: Item[] = incoming.map((f) => ({
      id: idRef.current++,
      fileName: f.name,
      state: "queued" as ItemState,
    }));
    setItems((prev) => [...prev, ...fresh]);
    cancelRef.current = false;
    setRunning(true);

    const fileList = incoming;
    let cursor = 0;
    async function worker() {
      while (cursor < fileList.length) {
        if (cancelRef.current) return;
        const i = cursor++;
        const item = fresh[i];
        const file = fileList[i];
        try {
          patch(item.id, { state: "reading" });
          const img: PreparedImage = await prepareImage(file);
          if (cancelRef.current) return;
          patch(item.id, { state: "verifying", previewUrl: img.previewUrl });
          const result = await verifyApplication([{ base64: img.base64, mimeType: img.mimeType }], null);
          patch(item.id, { state: "done", result });
        } catch (e) {
          patch(item.id, { state: "error", error: e instanceof Error ? e.message : "Failed" });
        }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    // Anything still in flight when a cancel landed is marked canceled (distinct from a real error).
    if (cancelRef.current) {
      setItems((prev) =>
        prev.map((it) => (it.state === "queued" || it.state === "reading" || it.state === "verifying" ? { ...it, state: "canceled" } : it))
      );
    }
    setRunning(false);
    cancelRef.current = false;
  }

  function cancel() {
    cancelRef.current = true;
  }

  function exportCsv() {
    const header = ["file", "overall", "issues", "failed_or_review_fields"];
    const rows = items
      .filter((i) => i.result)
      .map((i) => {
        const r = i.result!;
        const flaggedFields = r.fields.filter((f) => f.status !== "pass").map((f) => `${f.label} (${f.status})`);
        return [i.fileName, r.overall, String(flaggedFields.length), flaggedFields.join("; ")];
      });
    const csv = [header, ...rows]
      .map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ttb-batch-results.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const sorted = [...items].sort((a, b) => {
    const ra = a.result ? STATUS_RANK[a.result.overall] : -1; // unfinished/flagged first
    const rb = b.result ? STATUS_RANK[b.result.overall] : -1;
    return ra - rb || a.id - b.id;
  });

  return (
    <Gate>
    <div className="container">
      <div className="page-intro">
        <h1>Batch triage</h1>
        <p>
          Screen a stack of labels against TTB labeling requirements. Clean labels are cleared
          automatically; the ones that need a human rise to the top so you can work the exceptions.
        </p>
      </div>

      <div className="banner-note">
        Batch screens each label against <b>federal labeling requirements</b> (warning, required
        elements). To match a single label against a specific application&rsquo;s claimed values, use{" "}
        <Link href="/">Review an application</Link>.
      </div>

      <div className="toolbar">
        <button className="btn btn-primary" onClick={() => inputRef.current?.click()} disabled={running} type="button">
          {running ? "Processing…" : items.length ? "Add more labels" : "Upload labels"}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*,application/pdf"
          multiple
          hidden
          onChange={(e) => onFiles(e.target.files)}
        />
        {running && (
          <button className="btn btn-outline btn-sm" onClick={cancel} disabled={cancelRef.current} type="button">
            Cancel
          </button>
        )}
        <button className="btn btn-outline btn-sm" onClick={exportCsv} disabled={!items.some((i) => i.result)} type="button">
          Export CSV
        </button>
        <span className="spacer" />
        {items.length > 0 && (
          <span style={{ fontSize: "0.9rem", color: "var(--ink-muted)" }}>
            {done}/{items.length} done · <b style={{ color: flagged ? "var(--error)" : "var(--success)" }}>{flagged} flagged</b>
          </span>
        )}
      </div>

      {notice && (
        <div className="banner-note banner-note-err" role="status" style={{ marginBottom: 18 }}>
          {notice}
        </div>
      )}

      {items.length > 0 && (
        <div
          className="progress"
          style={{ marginBottom: 18 }}
          role="progressbar"
          aria-label="Batch progress"
          aria-valuemin={0}
          aria-valuemax={items.length}
          aria-valuenow={done}
          aria-valuetext={`${done} of ${items.length} labels processed`}
        >
          <i style={{ width: `${(done / items.length) * 100}%` }} />
        </div>
      )}

      {done > 0 && (
        <div className="triage">
          <div className="t-stat t-clear">
            <b>{cleared}</b>
            <span>cleared</span>
          </div>
          <div className="t-stat t-review">
            <b>{needsReview}</b>
            <span>need review</span>
          </div>
          <div className="t-stat">
            <b>{done}/{items.length}</b>
            <span>processed</span>
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <div className="card">
          <div className="loading" style={{ color: "var(--ink-muted)" }}>
            <div style={{ fontSize: "2.4rem" }} aria-hidden>🗂️</div>
            <div>No labels yet. Upload a set to begin.</div>
          </div>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="batch">
            <caption className="sr-only">
              Batch results, labels needing review sorted first. {done} of {items.length} processed.
            </caption>
            <thead>
              <tr>
                <th scope="col" style={{ width: 56 }}>
                  <span className="sr-only">Label thumbnail</span>
                </th>
                <th scope="col">Label</th>
                <th scope="col" style={{ width: 130 }}>Result</th>
                <th scope="col" style={{ width: 90 }}>Issues</th>
                <th scope="col">Flagged items</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((it) => {
                const r = it.result;
                const flaggedFields = r ? r.fields.filter((f) => f.status !== "pass") : [];
                return (
                  <tr key={it.id}>
                    <td>
                      {it.previewUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className="thumb" src={it.previewUrl} alt="" />
                      ) : (
                        <span aria-hidden>🏷️</span>
                      )}
                    </td>
                    <td>{it.fileName}</td>
                    <td>
                      {r ? (
                        <StatusBadge status={r.overall} />
                      ) : it.state === "error" ? (
                        <span className="badge fail"><span className="dot" aria-hidden />Error</span>
                      ) : it.state === "canceled" ? (
                        <span style={{ color: "var(--ink-muted)", fontSize: "0.85rem" }}>Canceled</span>
                      ) : (
                        <span style={{ color: "var(--ink-muted)", fontSize: "0.85rem" }}>
                          {it.state === "reading" ? "Reading…" : it.state === "verifying" ? "Verifying…" : "Queued"}
                        </span>
                      )}
                    </td>
                    <td>{r ? flaggedFields.length : it.error ? "—" : ""}</td>
                    <td style={{ fontSize: "0.85rem", color: "var(--ink-muted)" }}>
                      {it.error
                        ? it.error
                        : flaggedFields.map((f) => f.label).join(", ") || (r ? "None" : "")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
    </Gate>
  );
}
