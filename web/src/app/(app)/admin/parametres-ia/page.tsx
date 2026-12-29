"use client";

import React, { useState, useEffect, Suspense } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/session";
import { canAccessAdmin } from "@/lib/permissions";
import type { AiParams } from "@/lib/mock/aiParams";
import { Toast } from "@/components/ui";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";
import { getAdminModelConfig, saveAdminModelConfig } from "@/services/api";

const INITIAL_AI_PARAMS: AiParams = {
  model: "",
  temperature: 0,
  topP: 0,
  repetitionPenalty: 1,
  maxLength: 128,
  ragThreshold: 0,
};

type NumericAiParam = Exclude<keyof AiParams, "model">;

function SliderField({
  params,
  fieldKey,
  label,
  min,
  max,
  step,
  onChange,
}: {
  params: AiParams;
  fieldKey: NumericAiParam;
  label: string;
  min: number;
  max: number;
  step: number;
  onChange: (field: NumericAiParam, value: number) => void;
}) {
  const value = params[fieldKey];
  return (
    <label className="flex flex-col gap-[8px]">
      <span className="flex justify-between text-[14.5px] font-semibold">
        {label}
        <span className="font-normal text-[#566079]">{value}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(fieldKey, parseFloat(e.target.value))}
        className="w-full m-0 accent-[#1565E0]"
      />
    </label>
  );
}

function ParamsContent() {
  useLocale();
  const { user: currentUser, isLoading } = useSession();
  const router = useRouter();

  const [params, setParams] = useState<AiParams>(INITIAL_AI_PARAMS);
  const [initialParams, setInitialParams] = useState<AiParams | null>(null);
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ message: string; variant: "success" | "error" } | null>(null);

  useEffect(() => {
    if (!isLoading && !canAccessAdmin(currentUser)) {
      router.replace("/chat");
    }
  }, [currentUser, isLoading, router]);

  useEffect(() => {
    getAdminModelConfig()
      .then((config) => {
        const loadedParams = {
          model: config.model_name,
          temperature: config.temperature,
          topP: config.top_p,
          repetitionPenalty: config.repeat_penalty,
          maxLength: config.max_tokens,
          ragThreshold: config.confidence_threshold,
        };
        setParams(loadedParams);
        setInitialParams(loadedParams);
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : TEXTS.toasts.operationFailed;
        setLoadError(message);
        setToast({
          message,
          variant: "error",
        });
      })
      .finally(() => setLoadingData(false));
  }, []);

  const handleChange = <K extends keyof AiParams>(key: K, value: AiParams[K]) => {
    setParams((prev) => ({ ...prev, [key]: value }));
  };

  const handleNumericChange = (key: NumericAiParam, value: number) => {
    handleChange(key, value);
  };

  const handleReset = () => {
    if (initialParams) setParams({ ...initialParams });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveAdminModelConfig({
        model_name: params.model,
        temperature: params.temperature,
        top_p: params.topP,
        repeat_penalty: params.repetitionPenalty,
        max_tokens: params.maxLength,
        confidence_threshold: params.ragThreshold,
      });
      setToast({ message: TEXTS.toasts.modelParamsSaved, variant: "success" });
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full min-w-0 flex-col overflow-x-hidden">
        <main className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
          {loadingData ? (
            <div className="flex items-center justify-center h-32 text-[#566079]">{TEXTS.common.loading}</div>
          ) : loadError ? (
            <p role="alert" className="p-6 text-[14px] text-[#B42318]">{loadError}</p>
          ) : (
            <>
              {/* Desktop */}
              <div className="hidden md:block p-[34px_42px]">
                <section className="w-full max-w-[666px] box-border border border-[#DDE3EE] rounded-[16px] p-[22px] flex flex-col gap-[20px]">
                  <label className="flex flex-col gap-[7px] text-[14.5px] font-semibold">
                    {TEXTS.admin.ollamaModel}
                    <input
                      type="text"
                      value={params.model}
                      onChange={(e) => handleChange("model", e.target.value)}
                      className="h-[46px] box-border border border-[#C5CDDD] rounded-[10px] px-[14px] text-[15px] font-normal text-[#0B1536] bg-white outline-none focus:border-[#1565E0]"
                    />
                  </label>
                  <SliderField params={params} onChange={handleNumericChange} label={TEXTS.admin.temperature} fieldKey="temperature" min={0} max={1} step={0.1} />
                  <SliderField params={params} onChange={handleNumericChange} label={TEXTS.admin.topP} fieldKey="topP" min={0} max={1} step={0.05} />
                  <SliderField params={params} onChange={handleNumericChange} label={TEXTS.admin.repetitionPenalty} fieldKey="repetitionPenalty" min={1} max={2} step={0.05} />
                  {params.repetitionPenalty >= 1.5 && (
                    <p className="m-0 -mt-[12px] text-[13px] text-[#9A4B00]">
                      {TEXTS.admin.highRepetitionPenalty}
                    </p>
                  )}
                  <SliderField params={params} onChange={handleNumericChange} label={TEXTS.admin.maxResponseLength} fieldKey="maxLength" min={128} max={4096} step={128} />
                  <SliderField params={params} onChange={handleNumericChange} label={TEXTS.admin.ragConfidenceThreshold} fieldKey="ragThreshold" min={0} max={1} step={0.05} />
                  {params.ragThreshold >= 0.85 && (
                    <p className="m-0 -mt-[12px] text-[13px] text-[#A11D1D]">
                      {TEXTS.admin.highRagThreshold}
                    </p>
                  )}
                  <div className="flex justify-end gap-[10px] mt-[2px]">
                    <button type="button" onClick={handleReset} className="h-[46px] px-[22px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[15px] font-medium">{TEXTS.admin.reset}</button>
                    <button type="button" onClick={handleSave} disabled={saving} className="h-[46px] px-[22px] border-0 rounded-[999px] bg-[#1565E0] text-white text-[15px] font-medium disabled:opacity-60">{saving ? TEXTS.common.loading : TEXTS.admin.saveModelSettings}</button>
                  </div>
                </section>
              </div>

              {/* Mobile */}
              <div className="flex flex-col gap-[18px] p-[18px_16px_0] md:hidden">
                <label className="flex flex-col gap-[7px] text-[14.5px] font-semibold">
                  {TEXTS.admin.ollamaModel}
                  <input
                    type="text"
                    value={params.model}
                    onChange={(e) => handleChange("model", e.target.value)}
                    className="h-[46px] box-border border border-[#C5CDDD] rounded-[10px] px-[14px] text-[15px] font-normal text-[#0B1536] bg-white outline-none focus:border-[#1565E0]"
                  />
                </label>
                <SliderField params={params} onChange={handleNumericChange} label={TEXTS.admin.temperature} fieldKey="temperature" min={0} max={1} step={0.1} />
                <SliderField params={params} onChange={handleNumericChange} label={TEXTS.admin.topP} fieldKey="topP" min={0} max={1} step={0.05} />
                <SliderField params={params} onChange={handleNumericChange} label={TEXTS.admin.repetitionPenalty} fieldKey="repetitionPenalty" min={1} max={2} step={0.05} />
                {params.repetitionPenalty >= 1.5 && (
                  <p className="m-0 -mt-[10px] text-[13px] text-[#9A4B00]">
                    {TEXTS.admin.highRepetitionPenalty}
                  </p>
                )}
                <SliderField params={params} onChange={handleNumericChange} label={TEXTS.admin.maxResponseLength} fieldKey="maxLength" min={128} max={4096} step={128} />
                <SliderField params={params} onChange={handleNumericChange} label={TEXTS.admin.ragConfidenceThreshold} fieldKey="ragThreshold" min={0} max={1} step={0.05} />
                {params.ragThreshold >= 0.85 && (
                  <p className="m-0 -mt-[10px] text-[13px] text-[#A11D1D]">
                    {TEXTS.admin.highRagThreshold}
                  </p>
                )}
              </div>
            </>
          )}
        </main>

        {/* Mobile footer */}
        <div className="flex md:hidden flex-none border-t border-[#E3E8F1] p-[12px_16px_16px] gap-[10px]">
          <button type="button" onClick={handleReset} className="flex-1 h-[48px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[15px] font-medium">{TEXTS.admin.reset}</button>
          <button type="button" onClick={handleSave} disabled={saving} className="flex-1 h-[48px] border-0 rounded-[999px] bg-[#1565E0] text-white text-[15px] font-medium disabled:opacity-60">{saving ? TEXTS.common.loading : TEXTS.admin.saveModelSettings}</button>
        </div>
      {toast && <Toast message={toast.message} variant={toast.variant} onClose={() => setToast(null)} />}
    </div>
  );
}

export default function ParametresIaPage() {
  return (
    <Suspense fallback={null}>
      <ParamsContent />
    </Suspense>
  );
}
