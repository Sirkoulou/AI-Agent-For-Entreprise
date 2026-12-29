"use client";

import React from "react";
import { LogoutButton } from "@/components/LogoutButton";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";

export default function DelaiDepassePage() {
  useLocale();
  return (
    <section className="w-full max-w-[400px] box-border bg-white border border-[#DFE5F0] rounded-[18px] p-[26px_24px_28px] flex flex-col gap-[14px] shadow-sm">
      <div className="w-[44px] h-[44px] rounded-full bg-[#FFF3D6] text-[#9A4B00] flex items-center justify-center">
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
          <path d="M12 8v5M12 16.5h.01" />
        </svg>
      </div>

      <h1 className="m-0 text-[24px] font-bold tracking-[-0.01em] text-[#0B1536]">
        {TEXTS.auth.delayExceededTitle}
      </h1>

      <p className="m-0 text-[15px] leading-[1.5] text-[#566079]">
        {TEXTS.auth.delayExceededDescription}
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
