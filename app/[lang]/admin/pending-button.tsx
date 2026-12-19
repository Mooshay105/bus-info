"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";

/** A submit button that disables itself while its form is sending, and shows a spinner when it was the one pressed. */
type PendingButtonProps = ComponentProps<"button"> & {
  /** Label shown while this button's submission is in progress. */
  pendingLabel: string;
};

export function PendingButton({ pendingLabel, children, disabled, className, ...props }: PendingButtonProps) {
  const { pending, data, action } = useFormStatus();
  const pressed =
    pending && (typeof props.formAction === "function" ? action === props.formAction : props.name ? data?.get(props.name) === String(props.value) : true);
  return (
    <button {...props} disabled={disabled || pending} aria-busy={pressed} className={`inline-flex items-center gap-2 ${className ?? ""} aria-busy:disabled:opacity-100`}>
      {pressed && <span aria-hidden className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {pressed ? pendingLabel : children}
    </button>
  );
}
