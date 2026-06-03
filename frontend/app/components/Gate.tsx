"use client";

import { useAccessGate } from "../lib/useAccessGate";
import { DASHBOARD_URL, logout, MeUser } from "../lib/api";

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="container">
      <div className="card" style={{ maxWidth: 560, margin: "32px auto", textAlign: "center" }}>{children}</div>
    </div>
  );
}

function Loading() {
  return (
    <Centered>
      <div className="spinner" style={{ margin: "4px auto 14px" }} aria-hidden />
      <p style={{ color: "var(--ink-muted)" }}>Checking your access…</p>
    </Centered>
  );
}

function UnauthCard() {
  return (
    <Centered>
      <div className="emblem" style={{ margin: "0 auto 16px" }} aria-hidden>TTB</div>
      <h1>Sign in required</h1>
      <p style={{ color: "var(--ink-muted)" }}>
        This tool uses your stjarre dashboard account. Sign in there and return here — your session
        carries over automatically. Reviewers with a guest link can open it directly.
      </p>
      <a className="btn btn-primary" href={DASHBOARD_URL} style={{ marginTop: 16 }}>
        Continue to sign in →
      </a>
    </Centered>
  );
}

function ForbiddenCard({ user }: { user: MeUser | null }) {
  return (
    <Centered>
      <div className="emblem" style={{ margin: "0 auto 16px" }} aria-hidden>TTB</div>
      <h1>Access not provisioned</h1>
      <p style={{ color: "var(--ink-muted)" }}>
        You&rsquo;re signed in{user?.email ? <> as <b>{user.email}</b></> : ""}, but the Label
        Verification tool isn&rsquo;t assigned to your account.
      </p>
      <div className="banner-note" style={{ textAlign: "left" }}>
        Ask an administrator to assign the <b>Label Verification</b> tool to your account, then reload.
      </div>
      <a className="btn btn-outline" href={DASHBOARD_URL} style={{ marginTop: 16 }}>
        ← Back to dashboard
      </a>
    </Centered>
  );
}

function SignedInBar({ user }: { user: MeUser }) {
  return (
    <div className="container">
      <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 12, fontSize: "0.85rem", color: "var(--ink-muted)", paddingTop: 10 }}>
        <span>
          Signed in as <b style={{ color: "var(--ink)" }}>{user.email}</b>
          {user.isGuest ? " (guest)" : ""}
        </span>
        <button
          className="btn btn-outline btn-sm"
          type="button"
          onClick={() => {
            logout();
            window.location.href = "/";
          }}
        >
          Sign out
        </button>
      </div>
    </div>
  );
}

export default function Gate({ children }: { children: React.ReactNode }) {
  const state = useAccessGate();
  if (state.status === "loading") return <Loading />;
  if (state.status === "unauthenticated") return <UnauthCard />;
  if (state.status === "forbidden") return <ForbiddenCard user={state.user} />;
  return (
    <>
      {state.user?.email && <SignedInBar user={state.user} />}
      {children}
    </>
  );
}
