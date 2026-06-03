"use client";

// Guest landing. A guest link carries a short code with a capped token budget.
// The code is redeemed for a session token via the ttb API (which validates the
// code against the shared platform tables and mints a guest session). The code
// may arrive as /guest/?code=XXXX or as a trailing path segment /guest/XXXX.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { redeemGuest } from "../lib/api";

function readCode(): string | null {
  if (typeof window === "undefined") return null;
  const q = new URLSearchParams(window.location.search).get("code");
  if (q) return q;
  const seg = window.location.pathname.replace(/\/+$/, "").split("/").pop();
  return seg && seg !== "guest" ? seg : null;
}

type State = "redeeming" | "ok" | "error" | "none";

export default function GuestPage() {
  const [state, setState] = useState<State>("redeeming");
  const [msg, setMsg] = useState("");
  const router = useRouter();

  useEffect(() => {
    const code = readCode();
    if (!code) {
      setState("none");
      return;
    }
    redeemGuest(code)
      .then(() => {
        setState("ok");
        setTimeout(() => router.push("/"), 900);
      })
      .catch((e) => {
        setState("error");
        setMsg(e instanceof Error ? e.message : "Could not redeem this link.");
      });
  }, [router]);

  return (
    <div className="container">
      <div className="card" style={{ maxWidth: 560, margin: "24px auto", textAlign: "center" }}>
        <div className="emblem" style={{ margin: "0 auto 16px" }} aria-hidden>TTB</div>

        {state === "redeeming" && (
          <>
            <div className="spinner" style={{ margin: "8px auto 16px" }} aria-hidden />
            <h1>Signing you in…</h1>
            <p style={{ color: "var(--ink-muted)" }}>Activating your guest access.</p>
          </>
        )}

        {state === "ok" && (
          <>
            <h1>You&rsquo;re in</h1>
            <p style={{ color: "var(--ink-muted)" }}>Taking you to the label verifier…</p>
          </>
        )}

        {state === "error" && (
          <>
            <h1>Access link problem</h1>
            <div className="error-box" style={{ marginTop: 12, textAlign: "left" }}>{msg}</div>
          </>
        )}

        {state === "none" && (
          <>
            <h1>Guest access</h1>
            <p style={{ color: "var(--ink-muted)" }}>
              This page activates a guest access link. If you have one, open it directly — it
              includes your access code.
            </p>
            <Link href="/" className="btn btn-outline" style={{ marginTop: 16 }}>
              Go to the app
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
