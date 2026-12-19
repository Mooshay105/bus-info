"use client";

import { useEffect, useState } from "react";
import { banSelected, reviewSelected } from "../actions";
import { fill } from "@/lib/text";
import { PendingButton } from "./pending-button";

/** Id of the form that every queue checkbox belongs to. */
export const BULK_FORM = "bulk";

/** Checked and total counts of the queue checkboxes, optionally limited to one input name. */
type Selection = { checked: number; total: number };

function boxes(name?: string): HTMLInputElement[] {
  const selector = `input[type="checkbox"][form="${BULK_FORM}"]${name ? `[name="${name}"]` : ""}`;
  return [...document.querySelectorAll<HTMLInputElement>(selector)];
}

function useSelection(name?: string): Selection {
  const [selection, setSelection] = useState<Selection>({ checked: 0, total: 0 });
  useEffect(() => {
    const update = () => {
      const all = boxes(name);
      setSelection({ checked: all.filter((box) => box.checked).length, total: all.length });
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("change", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("change", update);
    };
  }, [name]);
  return selection;
}

export function SelectAll({ name, label }: { name: "edit" | "photo"; label: string }) {
  const { checked, total } = useSelection(name);
  return (
    <label className="flex items-center gap-2 text-sm font-normal text-muted">
      <input
        type="checkbox"
        className="size-4"
        checked={total > 0 && checked === total}
        ref={(box) => {
          if (box) box.indeterminate = checked > 0 && checked < total;
        }}
        onChange={(event) => {
          for (const box of boxes(name)) box.checked = event.target.checked;
          document.dispatchEvent(new Event("change"));
        }}
      />
      {label}
    </label>
  );
}

export function BulkBar({
  lang,
  labels,
}: {
  lang: string;
  labels: {
    selected: string;
    approve: string;
    reject: string;
    ban: string;
    note: string;
    approving: string;
    rejecting: string;
    loading: string;
  };
}) {
  const { checked } = useSelection();
  const none = checked === 0;
  return (
    <form
      id={BULK_FORM}
      action={reviewSelected}
      className="sticky top-0 z-10 -mx-5 flex flex-wrap items-center gap-2 border-b border-rule bg-street px-5 py-3"
    >
      <input type="hidden" name="lang" value={lang} />
      <span className="mr-2 text-sm text-muted">{fill(labels.selected, { n: checked })}</span>
      <PendingButton
        disabled={none}
        name="decision"
        value="approve"
        pendingLabel={labels.approving}
        className="rounded-md bg-ink px-3 py-1.5 text-street disabled:opacity-40"
      >
        {labels.approve}
      </PendingButton>
      <PendingButton
        disabled={none}
        name="decision"
        value="reject"
        pendingLabel={labels.rejecting}
        className="rounded-md border border-ink px-3 py-1.5 disabled:opacity-40"
      >
        {labels.reject}
      </PendingButton>
      <PendingButton
        disabled={none}
        name="decision"
        value="ban"
        formAction={banSelected}
        pendingLabel={labels.loading}
        className="px-2 text-sm text-danger underline disabled:opacity-40"
      >
        {labels.ban}
      </PendingButton>
      {!none && <p className="w-full text-xs text-muted">{labels.note}</p>}
    </form>
  );
}
