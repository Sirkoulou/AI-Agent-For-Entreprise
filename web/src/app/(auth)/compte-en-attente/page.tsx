"use client";

import React, { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";

function formatDate(value: string | null, locale: "fr" | "en"): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString(locale === "en" ? "en-US" : "fr-FR");
}

function CompteEnAttenteContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { locale } = useLocale();
  const createdDate = formatDate(searchParams.get("created_at"), locale);

  const description = createdDate
    ? TEXTS.auth.pendingDescriptionWithDate(createdDate)
    : TEXTS.auth.pendingDescriptionFallback;

  return (
    <section className="w-full max-w-[440px] box-border bg-white border border-[#DFE5F0] rounded-[18px] p-[26px_24px_28px] flex flex-col gap-[14px] shadow-sm">
      <div className="w-[44px] h-[44px] rounded-full bg-[#E4EEFD] text-[#1565E0] flex items-center justify-center">
        <svg
          aria-hidden="true"
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      </div>

      <h1 className="m-0 text-[24px] font-bold tracking-[-0.01em] text-[#0B1536]">
        {TEXTS.auth.pendingTitle}
      </h1>

      <p className="m-0 text-[15px] leading-[1.5] text-[#566079]">
        {description}
      </p>

      <Button
        type="button"
        variant="primary"
        size="lg"
        fullWidth
        className="mt-[4px]"
        onClick={() => router.replace("/connexion")}
      >
        {TEXTS.auth.backToLoginButton}
      </Button>
    </section>
  );
}

export default function CompteEnAttentePage() {
  return (
    <Suspense fallback={null}>
      <CompteEnAttenteContent />
    </Suspense>
  );
}
