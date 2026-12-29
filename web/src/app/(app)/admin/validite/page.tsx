"use client";

import React, { useState, useEffect, Suspense } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/session";
import { canAccessAdmin } from "@/lib/permissions";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";
import { Button, Modal, Toast } from "@/components/ui";
import { getAdminAccountPolicy, saveAdminAccountPolicy } from "@/services/api";

type ValiditySettings = {
  duration: number;
  unit: "days" | "weeks" | "months";
  autoDeactivate: boolean;
};

const apiUnit: Record<ValiditySettings["unit"], "days" | "weeks" | "months"> = {
  days: "days",
  weeks: "weeks",
  months: "months",
};

function ValiditeContent() {
  useLocale();
  const { user, isLoading } = useSession();
  const router = useRouter();

  const [initialSettings, setInitialSettings] = useState<ValiditySettings>({
    duration: 3,
    unit: "months",
    autoDeactivate: true,
  });
  const [duration, setDuration] = useState<number>(3);
  const [unit, setUnit] = useState<ValiditySettings["unit"]>("months");
  const [autoDeactivate, setAutoDeactivate] = useState<boolean>(true);

  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState<{
    message: string;
    variant: "success" | "error";
  } | null>(null);

  useEffect(() => {
    if (!isLoading && !canAccessAdmin(user)) {
      router.replace("/chat");
    }
  }, [user, isLoading, router]);

  useEffect(() => {
    getAdminAccountPolicy()
      .then((policy) => {
        const settings: ValiditySettings = {
          duration: policy.validity_value,
          unit: policy.validity_unit,
          autoDeactivate: Boolean(policy.auto_deactivate),
        };
        setInitialSettings(settings);
        setDuration(settings.duration);
        setUnit(settings.unit);
        setAutoDeactivate(settings.autoDeactivate);
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : TEXTS.toasts.operationFailed;
        setLoadError(message);
        setToastMessage({
          message,
          variant: "error",
        });
      })
      .finally(() => setLoadingData(false));
  }, []);

  const handleReset = () => {
    setDuration(initialSettings.duration);
    setUnit(initialSettings.unit);
    setAutoDeactivate(initialSettings.autoDeactivate);
  };

  const handleConfirmSave = async () => {
    setActionLoading(true);
    try {
      const updated: ValiditySettings = {
        duration: Number(duration) || 1,
        unit,
        autoDeactivate,
      };
      await saveAdminAccountPolicy({
        validity_value: updated.duration,
        validity_unit: apiUnit[updated.unit],
        auto_deactivate: updated.autoDeactivate,
      });
      setInitialSettings(updated);
      setToastMessage({
        message: TEXTS.toasts.validityDurationSaved,
        variant: "success",
      });
      setSaveModalOpen(false);
    } catch {
      setToastMessage({ message: TEXTS.toasts.operationFailed, variant: "error" });
    } finally {
      setActionLoading(false);
    }
  };

  if (loadError) {
    return <p role="alert" className="m-6 text-[14px] text-[#B42318]">{loadError}</p>;
  }

  if (isLoading || loadingData) {
    return (
      <div className="flex items-center justify-center h-full text-[#566079] text-sm">
        {TEXTS.common.loading}
      </div>
    );
  }

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full bg-white overflow-y-auto overflow-x-hidden">
      {toastMessage && (
        <Toast
          variant={toastMessage.variant}
          message={toastMessage.message}
          onClose={() => setToastMessage(null)}
        />
      )}

      {/* Modal confirmation sauvegarde */}
      <Modal
        isOpen={saveModalOpen}
        onClose={() => setSaveModalOpen(false)}
        title={TEXTS.modals.saveValidityDuration.title}
        description={TEXTS.modals.saveValidityDuration.description}
        confirmLabel={TEXTS.modals.saveValidityDuration.confirm}
        onConfirm={handleConfirmSave}
        isLoading={actionLoading}
      />

      <main className="flex-1 p-[18px_16px] md:p-[34px_42px]">
        <section className="w-full md:w-[666px] box-border border border-[#DDE3EE] rounded-[16px] p-[18px_16px] md:p-[22px] flex flex-col gap-[16px]">
          <p className="m-0 text-[14.5px] md:text-[15px] leading-[1.45] text-[#566079]">
            {TEXTS.admin.validityDescription}
          </p>

          <div className="flex flex-col gap-[8px]">
            <span className="text-[14.5px] font-semibold text-[#0B1536]">
              {TEXTS.admin.globalValidityDuration}
            </span>
            <div className="flex gap-[10px]">
              <input
                type="number"
                aria-label={TEXTS.admin.durationLabel}
                value={duration}
                min={1}
                onChange={(e) => setDuration(Math.max(1, parseInt(e.target.value) || 1))}
                className="w-[110px] md:w-[125px] h-[46px] box-border border border-[#C5CDDD] rounded-[10px] px-[14px] text-[15px] text-[#0B1536] bg-white outline-none focus:border-[#1565E0]"
              />
              <select
                aria-label={TEXTS.admin.durationUnitLabel}
                value={unit}
                onChange={(e) => setUnit(e.target.value as ValiditySettings["unit"])}
                className="flex-1 h-[46px] box-border border border-[#C5CDDD] rounded-[10px] px-[12px] text-[15px] text-[#0B1536] bg-white outline-none focus:border-[#1565E0]"
              >
                <option value="days">{TEXTS.admin.validityUnits.days}</option>
                <option value="weeks">{TEXTS.admin.validityUnits.weeks}</option>
                <option value="months">{TEXTS.admin.validityUnits.months}</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-[12px] text-[15px] text-[#0B1536] cursor-pointer">
            <input
              type="checkbox"
              checked={autoDeactivate}
              onChange={(e) => setAutoDeactivate(e.target.checked)}
              className="w-[18px] h-[18px] m-0 accent-[#1565E0] cursor-pointer flex-none"
            />
            <span>{TEXTS.admin.autoDeactivateAtExpiry}</span>
          </label>

          <div
            role="note"
            className="flex items-start gap-[12px] p-[12px_16px] md:p-[14px_20px] rounded-[12px] bg-[#FFF8E6] border border-[#F3D68A] text-[#9A4B00] text-[14.5px] md:text-[15px] leading-[1.45]"
          >
            <svg
              aria-hidden="true"
              className="w-[18px] h-[18px] flex-none mt-[2px]"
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
            <div>
              {TEXTS.admin.reactivationWindowNote}
            </div>
          </div>

          <div className="flex justify-end gap-[10px] pt-[4px]">
            <Button
              variant="outline"
              size="md"
              onClick={handleReset}
              disabled={actionLoading}
            >
              {TEXTS.common.cancel}
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={() => setSaveModalOpen(true)}
              disabled={actionLoading}
            >
              {TEXTS.common.save}
            </Button>
          </div>
        </section>
      </main>
    </div>
  );
}

export default function ValiditePage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center h-full text-[#566079] text-sm">
          {TEXTS.common.loading}
        </div>
      }
    >
      <ValiditeContent />
    </Suspense>
  );
}
