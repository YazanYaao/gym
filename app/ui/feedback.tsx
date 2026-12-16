"use client";

import { createContext, useEffect, useRef, useState } from "react";
import { Icon } from "./shared";

export const Feedback = createContext<(message: string) => void>(() => {});

export function Notifications({ children }: { children: React.ReactNode }) {
  const [notice, setNotice] = useState("");
  const status = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!notice) return;
    status.current?.focus();
    // Next can retain the old page when switching between schedule and bookings.
    const clear = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("a[href]")) setNotice("");
    };
    document.addEventListener("click", clear, true);
    return () => document.removeEventListener("click", clear, true);
  }, [notice]);
  return (
    <Feedback.Provider value={setNotice}>
      {notice && (
        <div role="status" ref={status} tabIndex={-1} className="notice">
          {notice}
          <button aria-label="Dismiss" onClick={() => setNotice("")}>
            <Icon name="close" />
          </button>
        </div>
      )}
      {children}
    </Feedback.Provider>
  );
}
