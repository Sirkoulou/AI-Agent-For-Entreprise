"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Button, Input } from "@/components/ui";
import { LogoutButton } from "@/components/LogoutButton";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";
import { useSession } from "@/lib/session";
import { requestAccountReactivation } from "@/services/api";

export default function DesactivePage() {
  useLocale();
  const router = useRouter();
  const { user, setUser } = useSession();
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [secondsRemaining, setSecondsRemaining] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.deactivatedAt) return;
    const deadline = new Date(user.deactivatedAt).getTime() + 48 * 60 * 60 * 1000;
    const timer = setInterval(() => {
      const remaining = Math.max(0, Math.floor((deadline - Date.now()) / 1000));
      setSecondsRemaining(remaining);
      if (remaining === 0) {
          clearInterval(timer);
          router.push("/delai-depasse");
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [router, user?.deactivatedAt]);

  const hours = Math.floor(secondsRemaining / 3600);
  const minutes = Math.floor((secondsRemaining % 3600) / 60);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await requestAccountReactivation(message);
      if (user) {
        setUser({
          ...user,
          hasReactivationRequest: true,
          statusText: TEXTS.admin.reactivationRequestSubmitted,
        });
      }
      router.push("/demande-envoyee");
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="w-full max-w-[400px] box-border bg-white border border-[#DFE5F0] rounded-[18px] p-[26px_24px_28px] flex flex-col gap-[14px] shadow-sm">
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
          <rect x="5" y="11" width="14" height="9" rx="2" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
      </div>

      <h1 className="m-0 text-[24px] font-bold tracking-[-0.01em] text-[#0B1536]">
        {TEXTS.auth.deactivatedTitle}
      </h1>

      <p className="m-0 text-[15px] leading-[1.5] text-[#566079]">
        {TEXTS.auth.deactivatedDescription}
      </p>

      {errorMessage && (
        <p role="alert" className="m-0 text-[14px] text-[#B42318]">
          {errorMessage}
        </p>
      )}

      <div className="self-stretch h-[30px] rounded-[999px] bg-[#EEF4FE] border border-[#C9DBFA] text-[#0F4FB8] text-[13px] font-medium flex items-center px-[12px]">
        {TEXTS.auth.remainingTimePrefix}
        {hours} h {minutes} min
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-[14px]">
        <Input
          type="text"
          label={TEXTS.auth.adminMessageLabel}
          placeholder={TEXTS.auth.adminMessagePlaceholder}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          disabled={submitting}
        >
          {submitting ? TEXTS.common.loading : TEXTS.auth.requestReactivationButton}
        </Button>

        <LogoutButton
          variant="outline"
          size="lg"
          fullWidth
          disabled={submitting}
        >
          {TEXTS.auth.logoutButton}
        </LogoutButton>
      </form>
    </section>
  );
}
