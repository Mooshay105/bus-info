"use client";

import { UserButton } from "@clerk/nextjs";

function changeLanguage(locale: string) {
  const url = new URL(window.location.href);
  url.pathname = url.pathname.replace(/^\/(en|sv)(?=\/|$)/, `/${locale}`);
  document.cookie = `lang=${locale}; path=/; max-age=31536000; samesite=lax`;
  window.location.assign(url);
}

export function AccountButton({ lang }: { lang: string }) {
  const label = lang === "sv" ? "Språk" : "Language";

  return (
    <UserButton>
      <UserButton.UserProfilePage
        label={label}
        url="language"
        labelIcon={
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <circle cx="12" cy="12" r="10" />
            <ellipse cx="12" cy="12" rx="4" ry="10" />
            <path d="M2 12h20" />
          </svg>
        }
      >
        <fieldset className="text-gray-900">
          <legend className="mb-4 text-lg font-bold">{label}</legend>
          <div className="inline-flex rounded-lg border border-rule bg-street p-1 text-ink">
            {Object.entries({ en: "English", sv: "Svenska" }).map(([locale, title]) => (
              <button
                key={locale}
                type="button"
                lang={locale}
                aria-pressed={lang === locale}
                onClick={() => lang !== locale && changeLanguage(locale)}
                className="cursor-pointer rounded-md px-4 py-2 aria-pressed:bg-ink aria-pressed:text-street"
              >
                {title}
              </button>
            ))}
          </div>
        </fieldset>
      </UserButton.UserProfilePage>
    </UserButton>
  );
}
