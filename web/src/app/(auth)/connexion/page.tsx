"use client";

import React, { Suspense, useState } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Input, Toast, PasswordInput } from "@/components/ui";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";
import { SessionLoginError, useSession } from "@/lib/session";
import { registerAccount } from "@/services/api";

function ConnexionContent() {
  useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, sessionError } = useSession();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | undefined>(undefined);
  const [feedback, setFeedback] = useState<{
    message: string;
    variant: "error" | "success";
  } | null>(() =>
    searchParams.get("expired") === "1"
      ? { message: TEXTS.toasts.sessionExpired, variant: "error" }
      : searchParams.get("reset") === "1"
        ? { message: TEXTS.auth.passwordResetSuccess, variant: "success" }
      : null
  );
  const [isLoading, setIsLoading] = useState(false);

  const validatePassword = (pw: string): string | undefined => {
    if (pw.length < 8) {
      return TEXTS.profile.passwordTooShort;
    }
    if (!/\d/.test(pw)) {
      return TEXTS.profile.passwordNumberRequired;
    }
    return undefined;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (mode === "register") {
      const pwError = validatePassword(password);
      if (pwError) {
        setPasswordError(pwError);
        return;
      }
      if (password !== confirmPassword) {
        setPasswordError(TEXTS.profile.passwordsDoNotMatch);
        return;
      }
      setPasswordError(undefined);
    }
    setIsLoading(true);
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        await registerAccount(fullName, email, password, confirmPassword);
        setMode("login");
        setFullName("");
        setPassword("");
        setConfirmPassword("");
        setPasswordError(undefined);
        setFeedback({ message: TEXTS.toasts.requestSent, variant: "success" });
      }
    } catch (error) {
      if (error instanceof SessionLoginError) {
        if (error.state === "deleted") {
          const params = new URLSearchParams();
          if (error.details?.deletedAt) params.set("deleted_at", error.details.deletedAt);
          if (error.details?.purgeAt) params.set("purge_at", error.details.purgeAt);
          const query = params.toString();
          router.push(query ? `/compte-supprime?${query}` : "/compte-supprime");
          return;
        }
        if (error.state === "pending") {
          const params = new URLSearchParams();
          if (error.details?.createdAt) params.set("created_at", error.details.createdAt);
          const query = params.toString();
          router.push(query ? `/compte-en-attente?${query}` : "/compte-en-attente");
          return;
        }
        if (error.state === "refused") {
          const params = new URLSearchParams();
          if (error.details?.purgeAt) params.set("purge_at", error.details.purgeAt);
          const query = params.toString();
          router.push(query ? `/demande-refusee?${query}` : "/demande-refusee");
          return;
        }
      }
      const stateMessages: Record<string, string> = {
        bad_credentials: TEXTS.toasts.invalidCredentials,
        pending: TEXTS.toasts.requestSent,
        refused: TEXTS.auth.refusedDescription,
        deleted: TEXTS.auth.deletedDescriptionFallback,
        deactivated: TEXTS.auth.deactivatedDescription,
      };
      const stateMessage =
        error instanceof SessionLoginError
          ? stateMessages[error.state] ?? TEXTS.toasts.operationFailed
          : null;
      setFeedback({
        message:
          stateMessage ??
          (error instanceof Error ? error.message : TEXTS.toasts.operationFailed),
        variant: "error",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const visibleFeedback =
    feedback ??
    (sessionError ? { message: sessionError, variant: "error" as const } : null);

  return (
    <div className="flex flex-col items-center gap-[16px] w-full max-w-[437px]">
      {visibleFeedback && (
        <Toast
          variant={visibleFeedback.variant}
          message={visibleFeedback.message}
          onClose={() => setFeedback(null)}
        />
      )}

      <section className="w-full box-border bg-white border border-[#DFE5F0] rounded-[18px] p-[28px_22px_30px] flex flex-col gap-[14px] shadow-sm">
        <Image
          src="/logo.png"
          alt={TEXTS.app.companyName}
          width={140}
          height={44}
          className="h-[44px] w-auto self-start mb-[6px]"
          priority
        />

        {mode === "login" ? (
          <>
            <h1 className="m-0 text-[26px] font-bold tracking-[-0.01em] text-[#0B1536]">
              {TEXTS.auth.loginTitle}
            </h1>
            <p className="m-0 text-[15px] leading-[1.45] text-[#566079]">
              {TEXTS.auth.loginDescription}
            </p>

            <form
              onSubmit={handleSubmit}
              className="flex flex-col gap-[14px] mt-[2px]"
            >
              <Input
                type="email"
                label={TEXTS.auth.emailLabel}
                placeholder={TEXTS.auth.emailPlaceholder}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />

              <PasswordInput
                label={TEXTS.auth.passwordLabel}
                placeholder={TEXTS.auth.passwordPlaceholder}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                error={passwordError}
              />

              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                disabled={isLoading}
                className="mt-[2px]"
              >
                {isLoading ? TEXTS.common.loading : TEXTS.auth.loginButton}
              </Button>
            </form>

            <button
              type="button"
              onClick={() => router.push("/mot-de-passe-oublie")}
              className="text-center text-[15px] font-medium underline text-[#0B1536] hover:text-[#1565E0] transition-colors"
            >
              {TEXTS.auth.forgotPassword}
            </button>

            <button
              type="button"
              onClick={() => {
                setPasswordError(undefined);
                setConfirmPassword("");
                setMode("register");
              }}
              className="text-center text-[15px] font-medium underline text-[#1565E0] bg-transparent border-0 cursor-pointer p-0"
            >
              {TEXTS.auth.createAccount}
            </button>
          </>
        ) : (
          <>
            <h2 className="m-0 text-[26px] font-bold tracking-[-0.01em] text-[#0B1536]">
              {TEXTS.auth.registerTitle}
            </h2>
            <p className="m-0 text-[15px] leading-[1.45] text-[#566079]">
              {TEXTS.auth.registerDescription}
            </p>

            <form
              onSubmit={handleSubmit}
              className="flex flex-col gap-[14px] mt-[2px]"
            >
              <Input
                type="text"
                label={TEXTS.auth.fullNameLabel}
                placeholder={TEXTS.auth.fullNamePlaceholder}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />

              <Input
                type="email"
                label={TEXTS.auth.emailLabel}
                placeholder={TEXTS.auth.emailPlaceholder}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />

              <PasswordInput
                label={TEXTS.auth.passwordLabel}
                placeholder={TEXTS.auth.passwordPlaceholder}
                value={password}
                onChange={(e) => {
                  const nextPassword = e.target.value;
                  setPassword(nextPassword);
                  setPasswordError(
                    mode === "register" && nextPassword
                      ? validatePassword(nextPassword)
                      : undefined,
                  );
                }}
                required
                error={passwordError}
              />

              <PasswordInput
                label={TEXTS.auth.confirmPasswordLabel}
                placeholder={TEXTS.auth.confirmPasswordPlaceholder}
                value={confirmPassword}
                onChange={(e) => {
                  const nextConfirm = e.target.value;
                  setConfirmPassword(nextConfirm);
                  if (passwordError === TEXTS.profile.passwordsDoNotMatch && nextConfirm === password) {
                    setPasswordError(undefined);
                  }
                }}
                required
                error={mode === "register" && password !== confirmPassword && confirmPassword.length > 0 ? TEXTS.profile.passwordsDoNotMatch : undefined}
              />

              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                disabled={isLoading}
                className="mt-[2px]"
              >
                {isLoading ? TEXTS.common.loading : TEXTS.auth.registerButton}
              </Button>
            </form>

            <button
              type="button"
              onClick={() => {
                setPasswordError(undefined);
                setMode("login");
              }}
              className="text-center text-[15px] font-medium underline text-[#1565E0] bg-transparent border-0 cursor-pointer p-0 mt-[4px]"
            >
              {TEXTS.auth.alreadyHaveAccount}
            </button>
          </>
        )}
      </section>

    </div>
  );
}

export default function ConnexionPage() {
  return (
    <Suspense fallback={null}>
      <ConnexionContent />
    </Suspense>
  );
}
