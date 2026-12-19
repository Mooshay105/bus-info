"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";

type Props = {
  lang: string;
  name: string;
  account: React.ReactNode;
  children: React.ReactNode;
};

export function HeaderNavigation({ lang, name, account, children }: Props) {
  const slot = useRef<HTMLDivElement>(null);
  const links = useRef<HTMLElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const [compact, setCompact] = useState(true);
  const menu = lang === "sv" ? "Meny" : "Menu";

  useLayoutEffect(() => {
    const space = slot.current!;
    const row = links.current!;
    function measure() {
      const overflow = row.getBoundingClientRect().width > space.getBoundingClientRect().width;
      if (!overflow) drawer.current?.close();
      setCompact(overflow);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(space);
    observer.observe(row);
    measure();
    return () => observer.disconnect();
  }, []);

  return (
    <header className="mx-auto flex w-full max-w-5xl items-center gap-6 whitespace-nowrap px-5 py-4">
      <Link href={`/${lang}`} className="text-lg font-bold tracking-tight">
        {name}
      </Link>
      <div ref={slot} className="relative flex min-w-0 flex-1 justify-end">
        <nav
          ref={links}
          aria-label={menu}
          className={`flex w-max shrink-0 gap-6 ${compact ? "invisible absolute right-0" : ""}`}
        >
          {children}
        </nav>
        {compact && (
          <button
            type="button"
            aria-label={menu}
            aria-haspopup="dialog"
            onClick={() => drawer.current?.showModal()}
            className="cursor-pointer p-1"
          >
            <svg width="24" height="24" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M2 5h20M2 12h20M2 19h20" />
            </svg>
          </button>
        )}
      </div>
      {account}
      <dialog
        ref={drawer}
        aria-label={menu}
        onClick={(event) => {
          if (event.target === event.currentTarget) drawer.current?.close();
        }}
        className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-80 max-w-[90vw] bg-street text-ink shadow-xl backdrop:bg-black/50"
      >
        <div className="min-h-full p-5">
          <div className="mb-4 flex items-center justify-between text-lg font-bold">
            {menu}
            <button
              type="button"
              aria-label={lang === "sv" ? "Stäng" : "Close"}
              onClick={() => drawer.current?.close()}
              className="cursor-pointer p-2"
            >
              <svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path d="M3 3l14 14M3 17 17 3" />
              </svg>
            </button>
          </div>
          <nav
            aria-label={menu}
            onClick={(event) => {
              if (event.target instanceof Element && event.target.closest("a")) drawer.current?.close();
            }}
            className="flex flex-col divide-y divide-rule whitespace-normal [&>a]:py-4"
          >
            {children}
          </nav>
        </div>
      </dialog>
    </header>
  );
}
