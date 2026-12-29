"use client";

import React, { useState, useEffect, Suspense, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/session";
import { canAccessAdmin } from "@/lib/permissions";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";
import { Button, Modal, Toast } from "@/components/ui";
import {
  decideRegistration,
  listPendingRegistrations,
  PendingRegistration,
} from "@/services/api";

function InscriptionsContent() {
  const { user, isLoading } = useSession();
  const { locale } = useLocale();
  const router = useRouter();

  const [requests, setRequests] = useState<PendingRegistration[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [selectedRequest, setSelectedRequest] = useState<PendingRegistration | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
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
      const data = await listPendingRegistrations();
      setRequests(data.registrations);
    } catch (error) {
      setToastMessage({
        message: error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
        variant: "error",
      });
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (!isLoading && canAccessAdmin(user)) {
      // This effect starts an authenticated API request; state updates follow its response.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void loadRequests();
    }
  }, [isLoading, loadRequests, user]);

  const requestDate = (createdAt: string) =>
    new Date(createdAt).toLocaleDateString(locale === "en" ? "en-US" : "fr-FR");

  const handleApproveClick = (req: PendingRegistration) => {
    setSelectedRequest(req);
    setModalOpen(true);
  };

  const handleConfirmApprove = async () => {
    if (!selectedRequest) return;
    setActionLoading(true);
    try {
      await decideRegistration(
        selectedRequest.user_id,
        "approve",
      );
      setToastMessage({
        message: TEXTS.toasts.accountApproved(selectedRequest.full_name),
        variant: "success",
      });
      setModalOpen(false);
      setSelectedRequest(null);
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

  const handleReject = async (req: PendingRegistration) => {
    setActionLoading(true);
    try {
      await decideRegistration(req.user_id, "refuse");
      setToastMessage({
        message: TEXTS.toasts.registrationRejected(req.full_name),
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

      {/* Modal confirmation approbation */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={TEXTS.modals.approveAccount.title}
        description={TEXTS.modals.approveAccount.description}
        confirmLabel={TEXTS.modals.approveAccount.confirm}
        onConfirm={handleConfirmApprove}
        isLoading={actionLoading}
      />

      <main className="flex-1 p-[18px_16px] md:p-[32px_42px]">
        <p className="m-0 mb-[16px] md:mb-[22px] text-[14.5px] md:text-[15px] leading-[1.45] text-[#566079]">
          {TEXTS.admin.inscriptionsDescription}
        </p>

        {requests.length === 0 ? (
          <div className="p-8 text-center text-[#566079] text-[15px] border border-[#DDE3EE] rounded-[16px]">
            {TEXTS.admin.noPendingInscriptions}
          </div>
        ) : (
          <>
            {/* Version Desktop : Table */}
            <div className="hidden md:block border border-[#DDE3EE] rounded-[16px] p-[6px_8px_4px]">
              <table className="w-full border-collapse text-[15px]">
                <thead>
                  <tr>
                    <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px] w-[167px]">
                      {TEXTS.admin.userNameColumn}
                    </th>
                    <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px] w-[249px]">
                      {TEXTS.admin.emailColumn}
                    </th>
                    <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px] w-[222px]">
                      {TEXTS.admin.requestDateColumn}
                    </th>
                    <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px]">
                      {TEXTS.admin.actionColumn}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {requests.map((req) => (
                    <tr key={req.user_id}>
                      <td className="p-[15px_12px] border-t border-[#E3E8F1] font-medium text-[#0B1536]">
                        {req.full_name}
                      </td>
                      <td className="p-[15px_12px] border-t border-[#E3E8F1] text-[#0B1536]">
                        {req.email}
                      </td>
                      <td className="p-[15px_12px] border-t border-[#E3E8F1] text-[#0B1536]">
                        {requestDate(req.created_at)}
                      </td>
                      <td className="p-[12px] border-t border-[#E3E8F1]">
                        <div className="flex gap-[9px]">
                          <Button
                            variant="primary"
                            size="md"
                            onClick={() => handleApproveClick(req)}
                            disabled={actionLoading}
                          >
                            {TEXTS.common.approve}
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
                  key={req.user_id}
                  className="border border-[#DDE3EE] rounded-[14px] p-[14px_16px] flex flex-col gap-[12px]"
                >
                  <div className="leading-[1.45]">
                    <div className="text-[15.5px] font-bold text-[#0B1536]">
                      {req.full_name}
                    </div>
                    <div className="text-[14.5px] text-[#566079]">
                      {req.email}
                    </div>
                    <div className="text-[14.5px] text-[#566079]">
                      {requestDate(req.created_at)}
                    </div>
                  </div>
                  <div className="flex gap-[9px]">
                    <Button
                      variant="primary"
                      className="flex-1 h-[42px] text-[14.5px]"
                      onClick={() => handleApproveClick(req)}
                      disabled={actionLoading}
                    >
                      {TEXTS.common.approve}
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
                </div>
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

export default function InscriptionsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center h-full text-[#566079] text-sm">
          {TEXTS.common.loading}
        </div>
      }
    >
      <InscriptionsContent />
    </Suspense>
  );
}
