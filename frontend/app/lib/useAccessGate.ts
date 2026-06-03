"use client";

import { useEffect, useState } from "react";
import { checkAccess, MeUser } from "./api";

export type AccessState =
  | { status: "loading" }
  | { status: "unauthenticated" }
  | { status: "forbidden"; user: MeUser | null }
  | { status: "ok"; user: MeUser | null };

// Mirrors the agent app's access gate: check the session (shared .stjarre.com
// cookie) against the API. 401 -> sign in; 403 -> signed in but not provisioned.
export function useAccessGate(): AccessState {
  const [state, setState] = useState<AccessState>({ status: "loading" });

  useEffect(() => {
    let alive = true;
    checkAccess()
      .then((r) => {
        if (!alive) return;
        if (r.status === 401) setState({ status: "unauthenticated" });
        else if (!r.authorized) setState({ status: "forbidden", user: r.user });
        else setState({ status: "ok", user: r.user });
      })
      .catch(() => {
        if (alive) setState({ status: "unauthenticated" });
      });
    return () => {
      alive = false;
    };
  }, []);

  return state;
}
