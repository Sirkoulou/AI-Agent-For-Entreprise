"use client";

import React, { useState, useEffect, useCallback, Suspense } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/session";
import { canAccessAdmin } from "@/lib/permissions";
import { TEXTS, translateRoleName } from "@/lib/texts";
import { useLocale } from "@/lib/locale";
import { Button, Modal, Toast } from "@/components/ui";
import {
  AdminRoleRecord,
  AdminUserRecord,
  assignAdminUserRole,
  deleteAdminUser,
  listAdminRoles,
  listAdminUsers,
  reactivateAdminUser,
  restoreAdminUser,
} from "@/services/api";
import type { User } from "@/lib/mock/users";

function mapAdminUser(record: AdminUserRecord, locale: "fr" | "en"): User {
  const status = record.deleted_at
    ? "deleted"
    : record.deactivated_at
      ? "disabled"
      : "active";
  const nameParts = record.full_name.trim().split(/\s+/);
  return {
    id: String(record.id),
    name: record.full_name,
    email: record.email,
    role: record.role_name ?? "",
    isAdmin: record.is_admin,
    status,
    statusText:
      status === "deleted"
        ? record.purge_at
          ? TEXTS.admin.purgeStatus(
              new Date(record.purge_at).toLocaleDateString(
                locale === "en" ? "en-US" : "fr-FR",
              ),
            )
          : TEXTS.admin.deletedUserStatus
        : status === "disabled"
          ? TEXTS.admin.disabledUserStatus
          : TEXTS.admin.activeUserStatus,
    statusType: status === "deleted" ? "danger" : status === "disabled" ? "warning" : "active",
    initials: nameParts.slice(0, 2).map((part) => part[0] ?? "").join("").toUpperCase(),
    expiresAt: record.valid_until ?? undefined,
  };
}

function UtilisateursContent() {
  const { user: currentUser, isLoading } = useSession();
  const { locale } = useLocale();
  const router = useRouter();

  const [users, setUsers] = useState<User[]>([]);
  const [roles, setRoles] = useState<AdminRoleRecord[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedUserForDelete, setSelectedUserForDelete] = useState<User | null>(null);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState<{
    message: string;
    variant: "success" | "error";
  } | null>(null);
  const [openDropdownUserId, setOpenDropdownUserId] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && !canAccessAdmin(currentUser)) {
      router.replace("/chat");
    }
  }, [currentUser, isLoading, router]);

  const loadUsers = useCallback(async () => {
    try {
      const [data, availableRoles] = await Promise.all([
        listAdminUsers(),
        listAdminRoles(),
      ]);
      setUsers(data.map((record) => mapAdminUser(record, locale)));
      setRoles(availableRoles);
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
    // User data is intentionally loaded once when the admin screen opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadUsers();
  }, [loadUsers]);

  const handleDeleteClick = (u: User) => {
    if (currentUser && u.id === currentUser.id) {
      setToastMessage({
        message:
          TEXTS.admin.accountCannotDeleteSelf,
        variant: "error",
      });
      return;
    }
    setSelectedUserForDelete(u);
    setDeleteModalOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!selectedUserForDelete) return;
    setActionLoading(true);
    try {
      await deleteAdminUser(Number(selectedUserForDelete.id));
      setToastMessage({
        message: TEXTS.toasts.accountDeleted(selectedUserForDelete.name),
        variant: "success",
      });
      setDeleteModalOpen(false);
      setSelectedUserForDelete(null);
      await loadUsers();
    } catch (error) {
      setToastMessage({
        message: error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
        variant: "error",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleReactivate = async (u: User) => {
    setActionLoading(true);
    try {
      await reactivateAdminUser(Number(u.id));
      setToastMessage({
        message: TEXTS.toasts.accountReactivated(u.name),
        variant: "success",
      });
      await loadUsers();
    } catch (error) {
      setToastMessage({
        message: error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
        variant: "error",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleRestore = async (u: User) => {
    setActionLoading(true);
    try {
      await restoreAdminUser(Number(u.id));
      setToastMessage({
        message: TEXTS.toasts.accountRestored(u.name),
        variant: "success",
      });
      await loadUsers();
    } catch (error) {
      setToastMessage({
        message: error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
        variant: "error",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleRoleSelect = async (u: User, roleName: string) => {
    setOpenDropdownUserId(null);
    const role = roles.find((item) => item.name === roleName);
    if (!role) return;
    try {
      await assignAdminUserRole(Number(u.id), role.id);
      setToastMessage({
        message: TEXTS.toasts.roleAssigned(u.name, roleName),
        variant: "success",
      });
      await loadUsers();
    } catch (error) {
      setToastMessage({
        message: error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
        variant: "error",
      });
    }
  };

  const filteredUsers = users.filter((u) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      u.name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q)
    );
  });

  const groupedUsers = filteredUsers.reduce((acc, user) => {
    const roleName = user.role || TEXTS.admin.noRole;
    if (!acc[roleName]) acc[roleName] = [];
    acc[roleName].push(user);
    return acc;
  }, {} as Record<string, User[]>);

  const sortedRoles = Object.keys(groupedUsers).sort((a, b) => {
    if (a === "Administrateur") return -1;
    if (b === "Administrateur") return 1;
    return a.localeCompare(b);
  });
  const displayRoleName = translateRoleName;

  const getStatusDotColor = (status: string) => {
    if (status === "active") return "#1E9E5A";
    if (status === "disabled") return "#D98A00";
    if (status === "deleted") return "#C0392B";
    return "#8C94A8";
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

      {/* Modal confirmation suppression */}
      <Modal
        isOpen={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title={TEXTS.modals.deleteAccount.title}
        description={TEXTS.modals.deleteAccount.description}
        confirmLabel={TEXTS.modals.deleteAccount.confirm}
        onConfirm={handleConfirmDelete}
        isLoading={actionLoading}
      />

      <main className="flex-1 p-[18px_16px] md:p-[34px_42px]">
        {/* Barre de recherche */}
        <div className="flex justify-between items-center mb-[18px] md:mb-[24px]">
          <input
            type="search"
            aria-label={TEXTS.admin.searchUser}
            placeholder={TEXTS.admin.searchUser}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full md:w-[292px] h-[44px] box-border border border-[#C5CDDD] rounded-[10px] px-[14px] text-[15px] text-[#0B1536] bg-white outline-none focus:border-[#1565E0]"
          />
        </div>

        {/* Version Desktop : Table */}
        <div className="hidden md:block border border-[#DDE3EE] rounded-[16px] p-[6px_8px_4px] relative">
          <table className="w-full border-collapse text-[15px]">
            <thead>
              <tr>
                <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px] w-[140px]">
                  {TEXTS.admin.userNameColumn}
                </th>
                <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px] w-[200px]">
                  {TEXTS.admin.emailColumn}
                </th>
                <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px] w-[233px]">
                  {TEXTS.admin.roleColumn}
                </th>
                <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px] w-[240px]">
                  {TEXTS.admin.statusColumn}
                </th>
                <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px]">
                  {TEXTS.admin.actionColumn}
                </th>
              </tr>
            </thead>
            <tbody>
              {sortedRoles.map((role) => (
                <React.Fragment key={role}>
                  {/* Header de groupe de rôle */}
                  <tr>
                    <td
                      colSpan={5}
                      className="bg-[#F6F8FC] p-[12px] text-[#566079] font-bold border-t border-[#DDE3EE]"
                    >
                      {displayRoleName(role)}
                    </td>
                  </tr>
                  {groupedUsers[role].map((u) => {
                    const isDropdownOpen = openDropdownUserId === u.id;
                    const isUserDisabled = u.status === "disabled";
                    const isUserDeleted = u.status === "deleted";
                    const isSelf = currentUser ? u.id === currentUser.id : false;

                    return (
                      <tr key={u.id}>
                        <td className="p-[12px] border-t border-[#E3E8F1] text-[#0B1536] font-medium leading-[1.4]">
                          {u.name}
                          {isSelf ? TEXTS.admin.youSuffix : ""}
                        </td>
                        <td className="p-[12px] border-t border-[#E3E8F1] text-[#0B1536]">
                          {u.email}
                        </td>
                        <td className="p-[12px] border-t border-[#E3E8F1]">
                          {/* Menu déroulant de rôle */}
                          <div className="relative w-[208px]">
                            <button
                              type="button"
                              aria-haspopup="listbox"
                              aria-expanded={isDropdownOpen}
                              disabled={isUserDisabled || isUserDeleted}
                              onClick={() =>
                                setOpenDropdownUserId((prev) =>
                                  prev === u.id ? null : u.id
                                )
                              }
                              className={`w-[208px] h-[38px] box-border border rounded-[10px] px-[12px] flex items-center justify-between text-[15px] cursor-pointer transition-colors ${
                                isUserDisabled || isUserDeleted
                                  ? "bg-[#F6F8FC] border-[#DDE3EE] text-[#5F6880] cursor-not-allowed"
                                  : isDropdownOpen
                                  ? "bg-white border-[#1565E0] text-[#0B1536]"
                                  : "bg-white border-[#C5CDDD] text-[#0B1536] hover:border-[#1565E0]"
                              }`}
                            >
                              <span className="truncate">{displayRoleName(u.role || "Stagiaire")}</span>
                              <svg
                                aria-hidden="true"
                                className="w-4 h-4 text-[#566079] flex-none"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="M6 9l6 6 6-6" />
                              </svg>
                            </button>

                            {isDropdownOpen && (
                              <div
                                role="listbox"
                                className="absolute top-[44px] left-0 z-20 w-[208px] box-border bg-white border border-[#DDE3EE] rounded-[12px] p-[6px] shadow-xl"
                              >
                                {roles.map(({ name: opt }) => {
                                  const isSelected =
                                    (u.role || "Stagiaire") === opt;
                                  return (
                                    <button
                                      key={opt}
                                      type="button"
                                      onClick={() => handleRoleSelect(u, opt)}
                                      className={`w-full h-[40px] flex items-center justify-between px-[10px] text-[15px] border-0 rounded-[8px] cursor-pointer text-left transition-colors ${
                                        isSelected
                                          ? "bg-[#E4EEFD] text-[#0F4FB8] font-medium"
                                          : "bg-transparent text-[#0B1536] hover:bg-[#F3F5F9]"
                                      }`}
                                    >
                                      <span>{displayRoleName(opt)}</span>
                                      {isSelected && (
                                        <svg
                                          aria-hidden="true"
                                          className="w-4 h-4 text-[#0F4FB8]"
                                          viewBox="0 0 24 24"
                                          fill="none"
                                          stroke="currentColor"
                                          strokeWidth="2"
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                        >
                                          <path d="M5 12.5l4.5 4.5L19 7" />
                                        </svg>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </td>

                        <td className="p-[12px] border-t border-[#E3E8F1] text-[#0B1536] text-[14.5px]">
                          <span className="inline-flex items-center gap-[8px]">
                            <span
                              className="w-[8px] h-[8px] rounded-full flex-none"
                              style={{
                                backgroundColor: getStatusDotColor(u.status),
                              }}
                            />
                            {u.statusText}
                          </span>
                        </td>

                        <td className="p-[12px] border-t border-[#E3E8F1]">
                          {u.status === "active" && !isSelf && (
                            <Button
                              variant="outline"
                              size="md"
                              onClick={() => handleDeleteClick(u)}
                              disabled={actionLoading}
                            >
                              {TEXTS.common.delete}
                            </Button>
                          )}
                          {u.status === "disabled" && (
                            <div className="flex gap-[9px]">
                              <Button
                                variant="primary"
                                size="md"
                                onClick={() => handleReactivate(u)}
                                disabled={actionLoading}
                              >
                                {TEXTS.common.reactivate}
                              </Button>
                              {!isSelf && (
                                <Button
                                  variant="outline"
                                  size="md"
                                  onClick={() => handleDeleteClick(u)}
                                  disabled={actionLoading}
                                >
                                  {TEXTS.common.delete}
                                </Button>
                              )}
                            </div>
                          )}
                          {u.status === "deleted" && (
                            <Button
                              variant="primary"
                              size="md"
                              onClick={() => handleRestore(u)}
                              disabled={actionLoading}
                            >
                              {TEXTS.common.restore}
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>

        {/* Version Mobile : Cartes (Mobile-Admin-1.html) */}
        <div className="flex md:hidden flex-col gap-[12px]">
          {sortedRoles.map((role) => (
            <div key={role} className="flex flex-col gap-[12px]">
              <div className="text-[14px] font-bold text-[#566079] bg-[#F6F8FC] p-[8px_16px] rounded-[8px] mt-[8px]">
                {displayRoleName(role)}
              </div>
              {groupedUsers[role].map((u) => {
                const isUserDisabled = u.status === "disabled";
                const isUserDeleted = u.status === "deleted";
                const isSelf = currentUser ? u.id === currentUser.id : false;

                return (
                  <div
                    key={u.id}
                    className="border border-[#DDE3EE] rounded-[14px] p-[14px_16px] flex flex-col gap-[12px]"
                  >
                    <div className="leading-[1.45]">
                      <div className="text-[15.5px] font-bold text-[#0B1536]">
                        {u.name}
                        {isSelf ? " (vous)" : ""}
                      </div>
                      <div className="text-[14.5px] text-[#566079]">{u.email}</div>
                    </div>

                    {/* Sélecteur de rôle mobile */}
                    <select
                      disabled={isUserDisabled || isUserDeleted}
                      value={u.role || "Stagiaire"}
                      onChange={(e) => handleRoleSelect(u, e.target.value)}
                      className="w-full h-[40px] box-border border border-[#C5CDDD] rounded-[10px] px-[12px] text-[14.5px] text-[#0B1536] bg-white disabled:bg-[#F6F8FC] disabled:text-[#5F6880]"
                    >
                      {roles.map(({ name: opt }) => (
                        <option key={opt} value={opt}>
                          {displayRoleName(opt)}
                        </option>
                      ))}
                    </select>

                    <div className="inline-flex items-center gap-[8px] text-[14px] text-[#0B1536]">
                      <span
                        className="w-[8px] h-[8px] rounded-full flex-none"
                        style={{
                          backgroundColor: getStatusDotColor(u.status),
                        }}
                      />
                      {u.statusText}
                    </div>

                    {(!isSelf || u.status !== "active") && (
                      <div className="flex gap-[9px]">
                        {u.status === "active" && !isSelf && (
                          <Button
                            variant="outline"
                            className="flex-1 h-[42px] text-[14.5px]"
                            onClick={() => handleDeleteClick(u)}
                            disabled={actionLoading}
                          >
                            {TEXTS.common.delete}
                          </Button>
                        )}
                        {u.status === "disabled" && (
                          <>
                            <Button
                              variant="primary"
                              className="flex-1 h-[42px] text-[14.5px]"
                              onClick={() => handleReactivate(u)}
                              disabled={actionLoading}
                            >
                              {TEXTS.common.reactivate}
                            </Button>
                            {!isSelf && (
                              <Button
                                variant="outline"
                                className="flex-1 h-[42px] text-[14.5px]"
                                onClick={() => handleDeleteClick(u)}
                                disabled={actionLoading}
                              >
                                {TEXTS.common.delete}
                              </Button>
                            )}
                          </>
                        )}
                        {u.status === "deleted" && (
                          <Button
                            variant="primary"
                            className="flex-1 h-[42px] text-[14.5px]"
                            onClick={() => handleRestore(u)}
                            disabled={actionLoading}
                          >
                            {TEXTS.common.restore}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}

export default function UtilisateursPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center h-full text-[#566079] text-sm">
          {TEXTS.common.loading}
        </div>
      }
    >
      <UtilisateursContent />
    </Suspense>
  );
}
