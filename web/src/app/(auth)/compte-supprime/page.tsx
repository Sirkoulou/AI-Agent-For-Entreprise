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

function CompteSupprimeContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { locale } = useLocale();
  const deletedDate = formatDate(searchParams.get("deleted_at"), locale);
  const purgeDate = formatDate(searchParams.get("purge_at"), locale);

  const description =
    deletedDate && purgeDate
      ? TEXTS.auth.deletedDescriptionWithDates(deletedDate, purgeDate)
      : purgeDate
        ? TEXTS.auth.deletedDescriptionWithPurgeDate(purgeDate)
        : TEXTS.auth.deletedDescriptionFallback;

  return (
    <section className="w-full max-w-[440px] box-border bg-white border border-[#DFE5F0] rounded-[18px] p-[26px_24px_28px] flex flex-col gap-[14px] shadow-sm">
      <div className="w-[44px] h-[44px] rounded-full bg-[#FDEFEF] text-[#A11D1D] flex items-center justify-center">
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
          <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
        </svg>
      </div>

      <h1 className="m-0 text-[24px] font-bold tracking-[-0.01em] text-[#0B1536]">
        {TEXTS.auth.deletedTitle}
      </h1>

      <p className="m-0 text-[15px] leading-[1.5] text-[#566079]">
        {description}
      </p>

      {purgeDate && (
        <div className="self-start h-[30px] rounded-[999px] bg-[#EEF4FE] border border-[#C9DBFA] text-[#0F4FB8] text-[13px] font-medium flex items-center px-[12px]">
          {TEXTS.auth.deletedRecoverablePrefix}
          {purgeDate}
        </div>
      )}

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

export default function CompteSupprimePage() {
  return (
    <Suspense fallback={null}>
      <CompteSupprimeContent />
    </Suspense>
  );
}
