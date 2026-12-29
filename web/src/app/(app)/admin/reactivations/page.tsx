"use client";

import React, { useState, useEffect, useCallback, Suspense } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/session";
import { canAccessAdmin } from "@/lib/permissions";
import {
  decideAdminReactivation,
  listAdminReactivations,
  reactivateAdminUser,
} from "@/services/api";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";
import { Button, Toast } from "@/components/ui";

type ReactivationRow = {
  id: string;
  userId: string;
  name: string;
  email: string;
  disabledDate: string;
  message: string | null;
  requestId: number | null;
  statusType: "request" | "remaining" | "expired";
  status: string;
  statusColor: string;
};

function ReactivationsContent() {
  const { user, isLoading } = useSession();
  const { locale } = useLocale();
  const router = useRouter();

  const [requests, setRequests] = useState<ReactivationRow[]>([]);
  const [loadingData, setLoadingData] = useState(true);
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

  const loadRequests = useCallback(async () => {
    try {
      const data = await listAdminReactivations();
      setRequests(data.map((item) => {
        const deactivatedAt = item.deactivated_at ? new Date(item.deactivated_at) : null;
        const remainingHours = deactivatedAt
          ? Math.ceil((deactivatedAt.getTime() + 48 * 60 * 60 * 1000 - Date.now()) / 3_600_000)
          : 0;
        const statusType = item.request_id
          ? "request"
          : remainingHours > 0
            ? "remaining"
            : "expired";
        const status = item.request_id
          ? TEXTS.admin.requestStatus
          : remainingHours > 0
            ? TEXTS.admin.noRequestStatus(remainingHours)
            : TEXTS.admin.expiredStatus;
        return {
          id: String(item.request_id ?? item.user_id),
          userId: String(item.user_id),
          name: item.full_name,
          email: item.email,
          disabledDate:
            deactivatedAt?.toLocaleDateString(
              locale === "en" ? "en-US" : "fr-FR",
            ) ?? "—",
          message: item.message,
          requestId: item.request_id,
          statusType,
          status,
          statusColor: item.request_id ? "#1565E0" : remainingHours > 0 ? "#8C94A8" : "#C0392B",
        };
      }));
    } catch (error) {
      setToastMessage({
        message: error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
        variant: "error",
      });
    } finally {
      setLoadingData(false);
    }
  }, [locale]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadRequests();
  }, [loadRequests]);

  const handleApprove = async (req: ReactivationRow) => {
    setActionLoading(true);
    try {
      if (req.requestId) {
        await decideAdminReactivation(req.requestId, true);
      } else {
        await reactivateAdminUser(Number(req.userId));
      }
      setToastMessage({
        message: TEXTS.toasts.accountReactivated(req.name),
        variant: "success",
      });
      await loadRequests();
    } catch (error) {
      setToastMessage({
        message: error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
        variant: "error",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async (req: ReactivationRow) => {
    setActionLoading(true);
    try {
      if (!req.requestId) return;
      await decideAdminReactivation(req.requestId, false);
      setToastMessage({
        message: TEXTS.toasts.reactivationRejected(req.name),
        variant: "success",
      });
      await loadRequests();
    } catch (error) {
      setToastMessage({
        message: error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
        variant: "error",
      });
    } finally {
      setActionLoading(false);
    }
  };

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

      <main className="flex-1 p-[18px_16px] md:p-[32px_42px]">
        <p className="m-0 mb-[16px] md:mb-[22px] text-[14.5px] md:text-[15px] leading-[1.45] text-[#566079]">
          {TEXTS.admin.reactivationIntro}
        </p>

        {/* Version Desktop : Table */}
        <div className="hidden md:block border border-[#DDE3EE] rounded-[16px] p-[6px_8px_4px]">
          <table className="w-full border-collapse text-[15px]">
            <thead>
              <tr>
                <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px]">
                  {TEXTS.admin.userNameColumn}
                </th>
                <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px]">
                  {TEXTS.admin.emailColumn}
                </th>
                <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px]">
                  {TEXTS.admin.deactivatedDateColumn}
                </th>
                <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px]">
                  {TEXTS.admin.messageColumn}
                </th>
                <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px]">
                  {TEXTS.admin.statusColumn}
                </th>
                <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px]">
                  {TEXTS.admin.actionColumn}
                </th>
              </tr>
            </thead>
            <tbody>
              {requests.map((req) => (
                <tr key={req.id}>
                  <td className="p-[12px] border-t border-[#E3E8F1] leading-[1.45] font-medium text-[#0B1536]">
                    {req.name}
                  </td>
                  <td className="p-[12px] border-t border-[#E3E8F1] text-[#0B1536]">
                    {req.email}
                  </td>
                  <td className="p-[12px] border-t border-[#E3E8F1] text-[#0B1536]">
                    {req.disabledDate}
                  </td>
                  <td className="p-[12px] border-t border-[#E3E8F1] leading-[1.45] text-[#0B1536]">
                    {req.message ?? TEXTS.admin.noRequestsMessage}
                  </td>
                  <td className="p-[12px] border-t border-[#E3E8F1] text-[14.5px]">
                    <span className="inline-flex items-center gap-[8px]">
                      <span
                        className="w-[8px] h-[8px] rounded-full flex-none"
                        style={{ backgroundColor: req.statusColor }}
                      />
                      {req.status}
                    </span>
                  </td>
                  <td className="p-[12px] border-t border-[#E3E8F1]">
                    {req.statusType === "request" && (
                      <div className="flex gap-[9px]">
                        <Button
                          variant="primary"
                          size="md"
                          onClick={() => handleApprove(req)}
                          disabled={actionLoading}
                        >
                          {TEXTS.common.reactivate}
                        </Button>
                        <Button
                          variant="outline"
                          size="md"
                          onClick={() => handleReject(req)}
                          disabled={actionLoading}
                        >
                          {TEXTS.common.reject}
                        </Button>
                      </div>
                    )}
                    {req.statusType === "expired" && (
                      <Button
                        variant="outline"
                        size="md"
                        onClick={() => handleApprove(req)}
                        disabled={actionLoading}
                      >
                        {TEXTS.common.reactivate}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Version Mobile : Cartes (Mobile-Admin-1.html) */}
        <div className="flex md:hidden flex-col gap-[12px]">
          {requests.map((req) => (
            <div
              key={req.id}
              className="border border-[#DDE3EE] rounded-[14px] p-[14px_16px] flex flex-col gap-[10px]"
            >
              <div className="leading-[1.45]">
                <div className="text-[15.5px] font-bold text-[#0B1536]">
                  {req.name}
                </div>
                <div className="text-[14.5px] text-[#566079]">{req.email}</div>
                <div className="text-[14.5px] text-[#566079]">
                  {TEXTS.admin.deactivatedOn(req.disabledDate)}
                </div>
                {req.message && (
                  <div className="text-[14px] text-[#0B1536] mt-[4px]">
                    « {req.message} »
                  </div>
                )}
              </div>

              <div className="inline-flex items-center gap-[8px] text-[14.5px] text-[#0B1536]">
                <span
                  className="w-[8px] h-[8px] rounded-full flex-none"
                  style={{ backgroundColor: req.statusColor }}
                />
                {req.status}
              </div>

              {req.statusType === "request" && (
                <div className="flex gap-[9px] mt-[2px]">
                  <Button
                    variant="primary"
                    className="flex-1 h-[42px] text-[14.5px]"
                    onClick={() => handleApprove(req)}
                    disabled={actionLoading}
                  >
                    {TEXTS.common.reactivate}
                  </Button>
                  <Button
                    variant="outline"
                    className="flex-1 h-[42px] text-[14.5px]"
                    onClick={() => handleReject(req)}
                    disabled={actionLoading}
                  >
                    {TEXTS.common.reject}
                  </Button>
                </div>
              )}

              {req.statusType === "expired" && (
                <Button
                  variant="outline"
                  className="w-full h-[42px] text-[14.5px] mt-[2px]"
                  onClick={() => handleApprove(req)}
                  disabled={actionLoading}
                >
                  {TEXTS.common.reactivate}
                </Button>
              )}
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}

export default function ReactivationsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center h-full text-[#566079] text-sm">
          {TEXTS.common.loading}
        </div>
      }
    >
      <ReactivationsContent />
    </Suspense>
  );
}
