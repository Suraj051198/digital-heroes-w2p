"use client";

import { useFormStatus } from "react-dom";

/**
 * A form's submit button that reacts the moment it is clicked: disabled, with
 * a spinner and a "working" label, until the server action finishes. Server
 * actions can take a few seconds (database round trips, rendering proofs or
 * print files), and a button that doesn't change looks broken.
 */
export default function SubmitButton({
  children,
  pendingText = "Working…",
  disabled,
  className = "",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { pendingText?: string }) {
  const { pending } = useFormStatus();
  return (
    <button {...rest} type="submit" disabled={disabled || pending} aria-busy={pending} className={`${className} ${pending ? "cursor-wait" : ""}`}>
      {pending ? (
        <span className="inline-flex items-center justify-center gap-2">
          <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
            <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="4" />
            <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
          </svg>
          {pendingText}
        </span>
      ) : (
        children
      )}
    </button>
  );
}
