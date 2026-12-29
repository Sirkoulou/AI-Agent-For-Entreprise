"use client";

import React, { Suspense, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Button, PasswordInput, Toast } from "@/components/ui";
import { resetPassword } from "@/services/api";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";

function PasswordRecoveryContent() {
  useLocale();
  const router = useRouter();
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    message: string;
    variant: "error" | "success";
  } | null>(null);

  const handleReset = async (event: React.FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    if (newPassword.length < 8 || !/\d/.test(newPassword)) {
      setFeedback({
        message: TEXTS.auth.passwordResetInvalid,
        variant: "error",
      });
      return;
    }
    if (newPassword !== confirmation) {
      setFeedback({
        message: TEXTS.profile.passwordsDoNotMatch,
        variant: "error",
      });
      return;
    }
    setIsLoading(true);
    try {
      await resetPassword({ code, new_password: newPassword, confirmation });
      router.replace("/connexion?reset=1");
    } catch (error) {
      setFeedback({
        message: error instanceof Error ? error.message : TEXTS.auth.passwordResetFailed,
        variant: "error",
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-[16px] w-full max-w-[437px]">
      {feedback && (
        <Toast
          variant={feedback.variant}
          message={feedback.message}
          onClose={() => setFeedback(null)}
        />
      )}

      <section className="w-full box-border bg-white border border-[#DFE5F0] rounded-[18px] p-[28px_22px_30px] flex flex-col gap-[14px] shadow-sm">
        <Image
          src="/logo.png"
          alt="AI-Entreprise"
          width={140}
          height={44}
          className="h-[44px] w-auto self-start mb-[6px]"
          priority
        />
        <h1 className="m-0 text-[26px] font-bold tracking-[-0.01em] text-[#0B1536]">
          {TEXTS.auth.passwordResetTitle}
        </h1>
        <p className="m-0 text-[15px] leading-[1.45] text-[#566079]">
          {TEXTS.auth.passwordResetDescription}
        </p>

        <form onSubmit={handleReset} className="flex flex-col gap-[14px] mt-[2px]">
          <label className="flex flex-col gap-[7px] text-[14.5px] font-medium text-[#0B1536]">
            {TEXTS.auth.recoveryCodeLabel}
            <input
              type="text"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              placeholder={TEXTS.auth.recoveryCodePlaceholder}
              autoComplete="off"
              required
              className="w-full h-[46px] box-border border border-[#C5CDDD] rounded-[10px] px-[14px] text-[15px] tracking-[0.08em] text-[#0B1536] bg-white outline-none focus:border-[#1565E0]"
            />
          </label>
          <PasswordInput
            label={TEXTS.profile.newPasswordLabel}
            placeholder={TEXTS.profile.newPasswordLabel}
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            required
          />
          <PasswordInput
            label={TEXTS.profile.confirmPasswordLabel}
            placeholder={TEXTS.profile.confirmPasswordLabel}
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            required
          />
          <Button type="submit" variant="primary" size="lg" fullWidth disabled={isLoading}>
            {isLoading ? TEXTS.common.loading : TEXTS.auth.saveNewPassword}
          </Button>
        </form>

        <p className="m-0 text-[13px] leading-[1.45] text-[#566079]">
          {TEXTS.auth.lostCodesDescription}
        </p>
        <button
          type="button"
          onClick={() => router.replace("/connexion")}
          className="text-center text-[15px] font-medium underline text-[#1565E0] bg-transparent border-0 cursor-pointer p-0"
        >
          {TEXTS.auth.backToLoginButton}
        </button>
      </section>
    </div>
  );
}

export default function PasswordRecoveryPage() {
  return (
    <Suspense fallback={null}>
      <PasswordRecoveryContent />
    </Suspense>
  );
}
