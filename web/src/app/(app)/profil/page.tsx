"use client";

import { useEffect, useState } from "react";
import { Button, PasswordInput, Modal, Toast } from "@/components/ui";
import { useSession } from "@/lib/session";
import { TEXTS, translateRoleName } from "@/lib/texts";
import { useLocale } from "@/lib/locale";
import { changeAccountPassword, getCurrentAccount } from "@/services/api";

type PasswordErrors = {
  oldPassword?: string;
  newPassword?: string;
  confirmPassword?: string;
};

export default function ProfilePage() {
  const { user, logout } = useSession();
  const { locale } = useLocale();
  const [passwordChangedAt, setPasswordChangedAt] = useState<string | null>(null);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordErrors, setPasswordErrors] = useState<PasswordErrors>({});
  const [isSavingPassword, setIsSavingPassword] = useState(false);
  const [toast, setToast] = useState<{
    variant: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    getCurrentAccount()
      .then((account) => {
        if (active) setPasswordChangedAt(account.password_changed_at);
      })
      .catch((error: unknown) => {
        if (active) {
          setToast({
            variant: "error",
            message: error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
          });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const resetPasswordForm = () => {
    setOldPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPasswordErrors({});
  };

  const closePasswordModal = () => {
    if (isSavingPassword) return;
    setIsPasswordModalOpen(false);
    resetPasswordForm();
  };

  const handlePasswordChange = async () => {
    const errors: PasswordErrors = {};
    if (!oldPassword) errors.oldPassword = TEXTS.profile.oldPasswordRequired;
    if (!newPassword) {
      errors.newPassword = TEXTS.profile.newPasswordRequired;
    } else if (newPassword.length < 8) {
      errors.newPassword = TEXTS.profile.passwordTooShort;
    }
    if (!confirmPassword) {
      errors.confirmPassword = TEXTS.profile.confirmPasswordRequired;
    } else if (newPassword !== confirmPassword) {
      errors.confirmPassword = TEXTS.profile.passwordsDoNotMatch;
    }

    setPasswordErrors(errors);
    if (Object.keys(errors).length > 0) return;
    if (!user) {
      setToast({ variant: "error", message: TEXTS.toasts.operationFailed });
      return;
    }

    setIsSavingPassword(true);
    try {
      await changeAccountPassword({
        current_password: oldPassword,
        new_password: newPassword,
        confirmation: confirmPassword,
      });
      setPasswordChangedAt(new Date().toISOString());
      setIsPasswordModalOpen(false);
      resetPasswordForm();
      setToast({ variant: "success", message: TEXTS.toasts.passwordChanged });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : TEXTS.toasts.operationFailed;
      if (message === TEXTS.profile.incorrectOldPassword) {
        setPasswordErrors({ oldPassword: message });
      } else {
        setToast({ variant: "error", message });
      }
    } finally {
      setIsSavingPassword(false);
    }
  };

  const accessExpiration = user?.expiresAt
    ? new Date(user.expiresAt).toLocaleDateString(locale === "en" ? "en-US" : "fr-FR")
    : "—";
  const passwordChangedLabel = passwordChangedAt
    ? new Date(passwordChangedAt).toLocaleDateString(locale === "en" ? "en-US" : "fr-FR")
    : "—";

  return (
    <>
      <main className="min-h-0 flex-1 overflow-y-auto bg-bg">
        <div className="flex w-full flex-col gap-4 p-4 md:w-[640px] md:max-w-full md:p-8">
          <section className="flex flex-col gap-1 rounded-[16px] border border-line-2 bg-white p-5">
            <div className="flex items-center gap-4 pb-3">
              <span className="flex h-16 w-16 flex-none items-center justify-center rounded-full bg-accent-soft text-[20px] font-semibold text-accent-dark">
                {user?.initials ?? ""}
              </span>
              <div className="flex min-w-0 flex-col">
                <h2 className="truncate text-[20px] font-bold text-ink">
                  {user?.name ?? ""}
                </h2>
                <span className="truncate text-[14.5px] text-muted">
                  {user?.email}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 border-b border-line-2 py-[10px]">
              <span className="text-muted">{TEXTS.profile.roleLabel}</span>
              <span className="text-right">{user?.role ? translateRoleName(user.role) : ""}</span>
            </div>
            <div className="flex items-center justify-between gap-4 border-b border-line-2 py-[10px]">
              <span className="text-muted">{TEXTS.profile.accessValidUntil}</span>
              <span className="text-right">{accessExpiration}</span>
            </div>
            <div className="flex items-center justify-between gap-4 border-b border-line-2 py-[10px]">
              <span className="text-muted">{TEXTS.profile.passwordLabel}</span>
              <span className="text-right text-ink">
                {passwordChangedLabel}
              </span>
            </div>

            <div className="flex flex-wrap gap-2 pt-3">
              <Button
                variant="outline"
                size="sm"
                className="h-9 px-4 text-[14px]"
                onClick={() => setIsPasswordModalOpen(true)}
              >
                {TEXTS.profile.changePassword}
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-9 px-4 text-[14px]"
                onClick={() => void logout()}
              >
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                  <path d="m16 17 5-5-5-5M21 12H9" />
                </svg>
                {TEXTS.auth.logoutButton}
              </Button>
            </div>
          </section>
        </div>
      </main>

      <Modal
        isOpen={isPasswordModalOpen}
        onClose={closePasswordModal}
        title={TEXTS.profile.changePassword}
        confirmLabel={TEXTS.common.save}
        onConfirm={() => void handlePasswordChange()}
        isLoading={isSavingPassword}
      >
        <div className="flex flex-col gap-3">
          <PasswordInput
            label={TEXTS.profile.oldPasswordLabel}
            value={oldPassword}
            onChange={(event) => {
              setOldPassword(event.target.value);
              setPasswordErrors((current) => ({
                ...current,
                oldPassword: undefined,
              }));
            }}
            error={passwordErrors.oldPassword}
            autoComplete="current-password"
          />
          <PasswordInput
            label={TEXTS.profile.newPasswordLabel}
            value={newPassword}
            onChange={(event) => {
              setNewPassword(event.target.value);
              setPasswordErrors((current) => ({
                ...current,
                newPassword: undefined,
              }));
            }}
            error={passwordErrors.newPassword}
            autoComplete="new-password"
          />
          <PasswordInput
            label={TEXTS.profile.confirmPasswordLabel}
            value={confirmPassword}
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              setPasswordErrors((current) => ({
                ...current,
                confirmPassword: undefined,
              }));
            }}
            error={passwordErrors.confirmPassword}
            autoComplete="new-password"
          />
        </div>
      </Modal>

      {toast && (
        <Toast
          variant={toast.variant}
          message={toast.message}
          onClose={() => setToast(null)}
        />
      )}
    </>
  );
}
