"use client";

import React, { useState, useEffect, Suspense } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/session";
import { canAccessAdmin } from "@/lib/permissions";
import { Toast } from "@/components/ui";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";
import { getAdminFaq, saveAdminFaq } from "@/services/api";

function FaqContent() {
  useLocale();
  const { user: currentUser, isLoading } = useSession();
  const router = useRouter();

  const [questions, setQuestions] = useState<string[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [toastVariant, setToastVariant] = useState<"success" | "error">("success");
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && !canAccessAdmin(currentUser)) {
      router.replace("/chat");
    }
  }, [currentUser, isLoading, router]);

  useEffect(() => {
    getAdminFaq()
      .then(({ questions: currentQuestions }) => setQuestions(currentQuestions))
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : TEXTS.toasts.operationFailed;
        setLoadError(message);
        setToastVariant("error");
        setToast(message);
      })
      .finally(() => setLoadingData(false));
  }, []);

  const handleChange = (index: number, value: string) => {
    setQuestions((prev) => prev.map((q, i) => (i === index ? value : q)));
  };

  const handleRemove = (index: number) => {
    setQuestions((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAdd = () => {
    setQuestions((prev) => [...prev, ""]);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveAdminFaq(questions.filter((q) => q.trim()));
      setToastVariant("success");
      setToast(TEXTS.toasts.faqSaved);
    } catch (error) {
      setToastVariant("error");
      setToast(error instanceof Error ? error.message : TEXTS.toasts.operationFailed);
    } finally {
      setSaving(false);
    }
  };

  if (loadingData) {
    return <div className="flex items-center justify-center h-full text-[#566079]">{TEXTS.common.loading}</div>;
  }
  if (loadError) {
    return <p role="alert" className="m-6 text-[14px] text-[#B42318]">{loadError}</p>;
  }

  return (
    <div className="flex h-full min-w-0 flex-col overflow-x-hidden">
        <main className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
          {/* Desktop */}
          <div className="hidden md:block p-[34px_42px]">
            <section className="w-full max-w-[750px] box-border border border-[#DDE3EE] rounded-[16px] p-[22px] flex flex-col gap-[12px]">
              <p className="m-0 mb-[4px] text-[15px] text-[#566079]">{TEXTS.admin.faqDescription}</p>
              {loadingData ? (
                <div className="text-[#566079]">{TEXTS.common.loading}</div>
              ) : (
                <>
                  {questions.map((q, i) => (
                    <div key={i} className="flex gap-[9px]">
                      <input
                        type="text"
                        aria-label={TEXTS.admin.questionLabel(i + 1)}
                        value={q}
                        onChange={(e) => handleChange(i, e.target.value)}
                        className="flex-1 min-w-0 h-[46px] box-border border border-[#C5CDDD] rounded-[10px] px-[14px] text-[15px] text-[#0B1536] bg-white outline-none focus:border-[#1565E0]"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemove(i)}
                        className="h-[46px] px-[18px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[14.5px] font-medium"
                      >{TEXTS.common.remove}</button>
                    </div>
                  ))}
                  <div className="flex items-center justify-between mt-[4px]">
                    <button
                      type="button"
                      onClick={handleAdd}
                      className="h-[38px] px-[18px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[14.5px] font-medium whitespace-nowrap flex items-center gap-[8px]"
                    >
                      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
                      {TEXTS.admin.addFaqQuestion}
                    </button>
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={saving}
                      className="h-[38px] px-[20px] border-0 rounded-[999px] bg-[#1565E0] text-white text-[14.5px] font-medium disabled:opacity-60"
                    >{saving ? TEXTS.common.loading : TEXTS.admin.saveFaq}</button>
                  </div>
                </>
              )}
            </section>
          </div>

          {/* Mobile */}
          <div className="flex flex-col gap-[10px] p-[16px_16px_0] md:hidden">
            <p className="m-0 mb-[2px] text-[14.5px] leading-[1.45] text-[#566079]">{TEXTS.admin.faqDescription}</p>
            {loadingData ? (
              <div className="text-[#566079]">{TEXTS.common.loading}</div>
            ) : (
              questions.map((q, i) => (
                <div key={i} className="flex gap-[8px]">
                  <input
                    type="text"
                    aria-label={TEXTS.admin.questionLabel(i + 1)}
                    value={q}
                    onChange={(e) => handleChange(i, e.target.value)}
                    className="flex-1 min-w-0 h-[46px] box-border border border-[#C5CDDD] rounded-[10px] px-[12px] text-[14px] text-[#0B1536] bg-white outline-none focus:border-[#1565E0]"
                    style={{ textOverflow: "ellipsis" }}
                  />
                  <button type="button" onClick={() => handleRemove(i)} className="h-[46px] px-[14px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[14px] font-medium">{TEXTS.common.remove}</button>
                </div>
              ))
            )}
          </div>
        </main>

        {/* Mobile footer */}
        <div className="flex md:hidden flex-none border-t border-[#E3E8F1] p-[12px_16px_16px] gap-[10px]">
          <button type="button" onClick={handleAdd} className="flex-[1.4] h-[48px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[15px] font-medium whitespace-nowrap">{TEXTS.admin.addFaqQuestion}</button>
          <button type="button" onClick={handleSave} disabled={saving} className="flex-1 h-[48px] border-0 rounded-[999px] bg-[#1565E0] text-white text-[15px] font-medium disabled:opacity-60">{saving ? TEXTS.common.loading : TEXTS.admin.saveFaq}</button>
        </div>
      {toast && <Toast message={toast} variant={toastVariant} onClose={() => setToast(null)} />}
    </div>
  );
}

export default function FaqPage() {
  return (
    <Suspense fallback={null}>
      <FaqContent />
    </Suspense>
  );
}
