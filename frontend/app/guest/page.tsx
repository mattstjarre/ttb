"use client";

// Guest landing. A guest link carries a short code with a capped token budget.
// In platform mode (step 6) the code is redeemed for a session via the stjarre
// auth API; here we capture it and hand the visitor into the app. The code may
// arrive as /guest/?code=XXXX or as a trailing path segment /guest/XXXX.

import { useEffect, useState } from "react";
import Link from "next/link";
import { setGuestToken } from "../lib/api";

function readCode(): string | null {
  if (typeof window === "undefined") return null;
  const q = new URLSearchParams(window.location.search).get("code");
  if (q) return q;
  const seg = window.location.pathname.replace(/\/+$/, "").split("/").pop();
  return seg && seg !== "guest" ? seg : null;
}

export default function GuestPage() {
  const [code, setCode] = useState<string | null>(null);

  useEffect(() => {
    const c = readCode();
    setCode(c);
    if (c) {
      // Step 6: exchange the code for a session token via /auth/redeem-guest.
      // For now, remember it so the API client can present it.
      window.localStorage.setItem("ttb_guest_code", c);
      setGuestToken(c);
    }
  }, []);

  return (
    <div className="container">
      <div className="card" style={{ maxWidth: 620, margin: "20px auto", textAlign: "center" }}>
        <div className="emblem" style={{ margin: "0 auto 16px" }} aria-hidden>TTB</div>
        <h1>Welcome</h1>
        {code ? (
          <>
            <p style={{ color: "var(--ink-muted)" }}>
              You&rsquo;re signed in with a guest access link. Your session has a limited usage
              allowance for evaluating the tool.
            </p>
            <p style={{ fontSize: "0.85rem", color: "var(--ink-muted)" }}>
              Access code <b>{code}</b>
            </p>
          </>
        ) : (
          <p style={{ color: "var(--ink-muted)" }}>
            This is a guest entry point. Open the app to verify a label.
          </p>
        )}
        <div style={{ display: "flex", gap: 12, justifyContent: "center", marginTop: 20 }}>
          <Link href="/" className="btn btn-primary">
            Verify a label
          </Link>
          <Link href="/batch/" className="btn btn-outline">
            Batch check
          </Link>
        </div>
      </div>
    </div>
  );
}
