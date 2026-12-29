"use client";

import React from "react";
import { LogoutButton } from "@/components/LogoutButton";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";

export default function DemandeEnvoyeePage() {
  useLocale();
  return (
    <section className="w-full max-w-[400px] box-border bg-white border border-[#DFE5F0] rounded-[18px] p-[26px_24px_28px] flex flex-col gap-[14px] shadow-sm">
      <div className="w-[44px] h-[44px] rounded-full bg-[#E9F8F0] text-[#0B6B3A] flex items-center justify-center">
        <svg
          aria-hidden="true"
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 12.5l4.5 4.5L19 7" />
        </svg>
      </div>

      <h1 className="m-0 text-[24px] font-bold tracking-[-0.01em] text-[#0B1536]">
        {TEXTS.auth.requestSentTitle}
      </h1>

      <p className="m-0 text-[15px] leading-[1.5] text-[#566079]">
        {TEXTS.auth.requestSentDescription}
      </p>

      <LogoutButton
        variant="primary"
        size="lg"
        fullWidth
        className="mt-[4px]"
      >
        {TEXTS.auth.backToLoginButton}
      </LogoutButton>
    </section>
  );
}
