"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { acknowledgeRecoveryCodes, getRecoveryCodes } from "@/services/api";
import { useSession } from "@/lib/session";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";

const STORAGE_KEY = "ai-entreprise:recovery-codes";

export default function RecoveryCodesPage() {
  useLocale();
  const router = useRouter();
  const { setRecoveryCodesPending } = useSession();
  const [codes, setCodes] = useState<string[]>([]);
  const [isAcknowledging, setIsAcknowledging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const stored = window.sessionStorage.getItem(STORAGE_KEY);
    if (!stored) {
      getRecoveryCodes()
        .then((response) => {
          if (!response.recovery_codes.length) return;
          window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(response.recovery_codes));
          // The authenticated recovery endpoint is the source of truth when the
          // login response was not retained by the browser.
          setCodes(response.recovery_codes);
          setRecoveryCodesPending(true);
        })
        .catch(() => undefined);
      return;
    }
    try {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.every((code) => typeof code === "string")) {
        // The browser session is the source of truth for this one-time display.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCodes(parsed);
        setRecoveryCodesPending(true);
      }
    } catch {
      window.sessionStorage.removeItem(STORAGE_KEY);
    }
  }, [setRecoveryCodesPending]);

  const finish = async () => {
    setIsAcknowledging(true);
    setError(null);
    try {
      await acknowledgeRecoveryCodes();
      setRecoveryCodesPending(false);
      window.sessionStorage.removeItem(STORAGE_KEY);
      router.replace("/chat");
    } catch (acknowledgementError) {
      setError(
        acknowledgementError instanceof Error
          ? acknowledgementError.message
          : TEXTS.recovery.confirmCodesError,
      );
    } finally {
      setIsAcknowledging(false);
    }
  };

  return (
    <main className="flex-1 min-w-0 overflow-y-auto bg-white p-[18px_16px] md:p-[34px_42px]">
      <section className="w-full max-w-[666px] border border-[#DDE3EE] rounded-[16px] p-[18px_16px] md:p-[22px] flex flex-col gap-[16px]">
        <div>
          <h1 className="m-0 text-[22px] font-bold text-[#0B1536]">{TEXTS.recovery.codesTitle}</h1>
          <p className="m-0 mt-[8px] text-[15px] leading-[1.5] text-[#566079]">
            {TEXTS.recovery.codesDescription}
          </p>
        </div>
        {codes.length > 0 ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-[10px]">
              {codes.map((code) => (
                <code
                  key={code}
                  className="border border-[#C5CDDD] rounded-[10px] bg-[#F6F8FC] px-[14px] py-[12px] text-center font-mono text-[16px] tracking-[0.08em] text-[#0B1536] select-all"
                >
                  {code}
                </code>
              ))}
            </div>
            <p className="m-0 text-[14px] leading-[1.45] text-[#9A4B00]">
              {TEXTS.recovery.codesWarning}
            </p>
            {error && <p role="alert" className="m-0 text-[14px] text-[#B42318]">{error}</p>}
            <Button type="button" variant="primary" size="lg" onClick={() => void finish()} disabled={isAcknowledging}>
              {isAcknowledging ? TEXTS.recovery.acknowledging : TEXTS.recovery.acknowledgeCodes}
            </Button>
          </>
        ) : (
          <>
            <p className="m-0 text-[15px] leading-[1.5] text-[#566079]">
              {TEXTS.recovery.noCodesAvailable}
            </p>
            <Button type="button" variant="primary" size="lg" onClick={finish}>
              {TEXTS.recovery.continue}
            </Button>
          </>
        )}
      </section>
    </main>
  );
}
