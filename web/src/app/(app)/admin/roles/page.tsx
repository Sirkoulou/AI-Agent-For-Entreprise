"use client";

import React, { useState, useEffect, useRef, useCallback, Suspense } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/session";
import { canAccessAdmin } from "@/lib/permissions";
import type { RoleItem } from "@/lib/mock/roles";
import type { User } from "@/lib/mock/users";
import type { FolderItem } from "@/lib/mock/knowledgeBase";
import { Modal, Toast } from "@/components/ui";
import { TEXTS, translateRoleName } from "@/lib/texts";
import { useLocale } from "@/lib/locale";
import {
  AdminRoleRecord,
  AdminUserRecord,
  assignAdminUserRole,
  createAdminRole,
  deleteAdminRole,
  getAdminRole,
  listAdminRoles,
  listAdminUsers,
  updateAdminRole,
  listKnowledgeFolders,
} from "@/services/api";

function mapRole(
  role: AdminRoleRecord,
  summaries: AdminRoleRecord[],
  folders: Map<number, { name: string }>,
): RoleItem {
  const summary = summaries.find((item) => item.id === role.id);
  return {
    id: String(role.id),
    name: role.name,
    membersCount: summary?.member_count ?? 0,
    accessibleFoldersCount: role.folder_ids?.length ?? 0,
    agendaManagement: role.can_manage_calendar,
    members: role.members?.map((member) => member.full_name) ?? [],
    accessibleFolders: (role.folder_ids ?? [])
      .map((folderId) => folders.get(folderId)?.name)
      .filter((name): name is string => Boolean(name)),
  };
}

function mapRoleUser(record: AdminUserRecord): User {
  const status = record.deleted_at
    ? "deleted"
    : record.deactivated_at
      ? "disabled"
      : "active";
  return {
    id: String(record.id),
    name: record.full_name,
    email: record.email,
    role: record.role_name ?? "",
    isAdmin: record.is_admin,
    status,
    statusText:
      status === "active"
        ? TEXTS.admin.activeUserStatus
        : status === "disabled"
          ? TEXTS.admin.disabledUserStatus
          : TEXTS.admin.deletedUserStatus,
    statusType: status === "active" ? "active" : status === "disabled" ? "warning" : "danger",
    initials: record.full_name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0] ?? "")
      .join("")
      .toUpperCase(),
  };
}

/* ── Dropdown Oui/Non ─────────────────────────────────────────────── */
function AgendaDropdown({
  value,
  onChange,
  fullWidth = false,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  fullWidth?: boolean;
}) {
  useLocale();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const borderColor = value ? "#1565E0" : "#C5CDDD";
  const widthClass = fullWidth ? "w-full" : "w-[145px]";

  return (
    <div ref={ref} className={`relative ${fullWidth ? "w-full" : "w-[145px]"}`}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((p) => !p)}
        className={`${widthClass} h-[38px] box-border flex items-center justify-between px-3 rounded-[10px] bg-white text-[15px] text-[#0B1536]`}
        style={{ border: `1px solid ${borderColor}` }}
      >
        {value ? TEXTS.common.yes : TEXTS.common.no}
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div
          role="listbox"
          className="absolute top-[44px] left-0 z-10 w-[207px] bg-white border border-[#DDE3EE] rounded-[12px] p-[6px] shadow-[0_10px_28px_rgba(11,21,54,.14)]"
        >
          {[true, false].map((opt) => (
            <div
              key={String(opt)}
              role="option"
              aria-selected={value === opt}
              onClick={() => { onChange(opt); setOpen(false); }}
              className={`h-[40px] flex items-center justify-between px-[10px] text-[15px] rounded-[8px] cursor-pointer ${value === opt ? "bg-[#E4EEFD] text-[#0F4FB8] font-medium" : "text-[#0B1536]"}`}
            >
              {opt ? TEXTS.common.yes : TEXTS.common.no}
              {value === opt && (
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7" /></svg>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Formulaire Créer/Modifier un rôle ───────────────────────────── */
interface RoleFormProps {
  initial?: RoleItem;
  folders: FolderItem[];
  users: User[];
  onCancel: () => void;
  onSaved: () => void;
  setToast: (msg: string | null) => void;
}

function RoleForm({ initial, folders, users, onCancel, onSaved, setToast }: RoleFormProps) {
  useLocale();
  const [name, setName] = useState(initial?.name ?? "");
  const [agenda, setAgenda] = useState(initial?.agendaManagement ?? false);
  const [selectedFolders, setSelectedFolders] = useState<string[]>(initial?.accessibleFolders ?? []);
  const [members, setMembers] = useState<string[]>(initial?.members ?? []);
  const [memberSearch, setMemberSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onOut(e: MouseEvent) {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) setDropdownOpen(false);
    }
    document.addEventListener("mousedown", onOut);
    return () => document.removeEventListener("mousedown", onOut);
  }, []);

  const filteredUsers = users.filter(
    (u) =>
      u.status === "active" &&
      !members.includes(u.name) &&
      u.name.toLowerCase().includes(memberSearch.toLowerCase())
  );

  const toggleFolder = (title: string) => {
    setSelectedFolders((prev) =>
      prev.includes(title) ? prev.filter((f) => f !== title) : [...prev, title]
    );
  };

  const addMember = (name: string) => {
    setMembers((prev) => [...prev, name]);
    setMemberSearch("");
    setDropdownOpen(false);
  };

  const removeMember = (name: string) => setMembers((prev) => prev.filter((m) => m !== name));

  const handleSave = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      const data = {
        name: name.trim(),
        can_manage_calendar: agenda,
        folder_ids: folders
          .filter((folder) => selectedFolders.includes(folder.title))
          .map((folder) => Number(folder.id)),
      };
      let roleId: number;
      if (initial) {
        roleId = Number(initial.id);
        await updateAdminRole(roleId, data);
        setToast(TEXTS.toasts.roleUpdated);
      } else {
        ({ role_id: roleId } = await createAdminRole(data));
        setToast(TEXTS.toasts.roleCreated);
      }
      const selectedUsers = users.filter(
        (user) => members.includes(user.name) && user.role !== name.trim(),
      );
      await Promise.all(
        selectedUsers.map((member) => assignAdminUserRole(Number(member.id), roleId)),
      );
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col">
      {/* Mobile : plein écran scrollable */}
      <main className="flex-1 overflow-y-auto">
        {/* Desktop layout */}
        <div className="hidden md:flex gap-[25px] p-[34px_42px] items-start">
          {/* Paramètres */}
          <section className="w-[474px] flex-none box-border border border-[#DDE3EE] rounded-[16px] p-[22px] flex flex-col gap-[14px]">
            <h2 className="m-0 text-[20px] font-semibold tracking-[-0.01em]">{TEXTS.admin.roleSettingsTitle}</h2>
            <label className="flex flex-col gap-[7px] text-[14.5px] font-medium">
              {TEXTS.admin.roleNameLabel}
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={TEXTS.admin.roleNamePlaceholder}
                className="h-[46px] box-border border border-[#C5CDDD] rounded-[10px] px-[14px] text-[15px] text-[#0B1536] bg-white outline-none focus:border-[#1565E0]"
              />
            </label>
            <fieldset className="m-0 p-0 border-0 flex flex-col gap-[14px]">
              <legend className="p-0 mb-[12px] text-[13.5px] text-[#566079]">{TEXTS.admin.accessibleFoldersLegend}</legend>
              {folders.map((f) => (
                <label key={f.id} className="flex items-center gap-[12px] text-[15px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedFolders.includes(f.title)}
                    onChange={() => toggleFolder(f.title)}
                    className="w-[18px] h-[18px] m-0 accent-[#1565E0]"
                  />
                  {f.title}
                </label>
              ))}
            </fieldset>
            <div className="flex flex-col gap-[8px]">
              <span className="text-[13.5px] text-[#566079]">{TEXTS.admin.agendaManagementLabel}</span>
              <AgendaDropdown value={agenda} onChange={setAgenda} />
            </div>
          </section>

          {/* Membres */}
          <section className="w-[479px] flex-none box-border border border-[#DDE3EE] rounded-[16px] p-[22px_22px_20px] flex flex-col">
            <h2 className="m-0 mb-[14px] text-[20px] font-semibold tracking-[-0.01em]">{TEXTS.admin.membersHeading}</h2>
            <div ref={searchRef} className="relative flex gap-[9px] mb-[12px]">
              <input
                type="text"
                aria-label={TEXTS.admin.searchApprovedAccounts}
                placeholder={TEXTS.admin.searchApprovedAccounts}
                value={memberSearch}
                onChange={(e) => { setMemberSearch(e.target.value); setDropdownOpen(true); }}
                onFocus={() => setDropdownOpen(true)}
                className="flex-1 min-w-0 h-[46px] box-border border border-[#C5CDDD] rounded-[10px] px-[14px] text-[15px] text-[#0B1536] bg-white outline-none focus:border-[#1565E0]"
              />
              <button
                type="button"
                onClick={() => { if (filteredUsers.length > 0) addMember(filteredUsers[0].name); }}
                className="h-[46px] px-[18px] border-0 rounded-[999px] bg-[#1565E0] text-white text-[15px] font-medium"
              >{TEXTS.common.add}</button>
              {dropdownOpen && filteredUsers.length > 0 && (
                <div className="absolute top-[52px] left-0 z-10 w-full bg-white border border-[#DDE3EE] rounded-[12px] p-[6px] shadow-[0_10px_28px_rgba(11,21,54,.14)] max-h-[200px] overflow-y-auto">
                  {filteredUsers.map((u) => (
                    <div
                      key={u.id}
                      onClick={() => addMember(u.name)}
                      className="h-[40px] flex items-center px-[10px] text-[15px] rounded-[8px] cursor-pointer hover:bg-[#F3F5F9]"
                    >{u.name}</div>
                  ))}
                </div>
              )}
            </div>
            <div className="flex flex-col flex-1">
              {members.map((m) => (
                <div key={m} className="flex items-center justify-between min-h-[52px] border-b border-[#E3E8F1]">
                  <span className="text-[15px]">{m}</span>
                  <button
                    type="button"
                    onClick={() => removeMember(m)}
                    className="h-[38px] px-[16px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[14.5px] font-medium"
                  >{TEXTS.common.remove}</button>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-[10px] mt-[18px]">
              <button
                type="button"
                onClick={onCancel}
                className="h-[38px] px-[18px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[14.5px] font-medium"
              >{TEXTS.common.cancel}</button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !name.trim()}
                className="h-[38px] px-[18px] border-0 rounded-[999px] bg-[#1565E0] text-white text-[14.5px] font-medium disabled:opacity-60 whitespace-nowrap"
              >{saving ? TEXTS.common.loading : TEXTS.admin.saveRoleButton}</button>
            </div>
          </section>
        </div>

        {/* Mobile layout */}
        <div className="flex flex-col gap-[14px] p-[16px] md:hidden">
          <label className="flex flex-col gap-[7px] text-[14.5px] font-medium">
            {TEXTS.admin.roleNameLabel}
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={TEXTS.admin.roleNamePlaceholder}
              className="h-[46px] box-border border border-[#C5CDDD] rounded-[10px] px-[14px] text-[15px] text-[#0B1536] bg-white outline-none focus:border-[#1565E0]"
            />
          </label>
          <fieldset className="m-0 p-0 border-0 flex flex-col gap-[12px]">
            <legend className="p-0 mb-[10px] text-[13.5px] text-[#566079]">{TEXTS.admin.accessibleFoldersLegend}</legend>
            {folders.map((f) => (
              <label key={f.id} className="flex items-center gap-[12px] text-[15px] cursor-pointer">
                <input type="checkbox" checked={selectedFolders.includes(f.title)} onChange={() => toggleFolder(f.title)} className="w-[18px] h-[18px] m-0 accent-[#1565E0]" />
                {f.title}
              </label>
            ))}
          </fieldset>
          <label className="flex flex-col gap-[7px] text-[13.5px] text-[#566079]">
            {TEXTS.admin.agendaManagementLabel}
            <select
              value={agenda ? "yes" : "no"}
              onChange={(e) => setAgenda(e.target.value === "yes")}
              className="h-[44px] box-border border border-[#C5CDDD] rounded-[10px] px-3 text-[15px] text-[#0B1536] bg-white"
            >
              <option value="yes">{TEXTS.common.yes}</option>
              <option value="no">{TEXTS.common.no}</option>
            </select>
          </label>
          <h2 className="m-[6px_0_0] text-[18px] font-semibold">{TEXTS.admin.membersHeading}</h2>
          <div ref={searchRef} className="relative flex gap-[8px]">
            <input
              type="text"
              aria-label={TEXTS.admin.searchApprovedAccounts}
              placeholder={TEXTS.admin.searchAccount}
              value={memberSearch}
              onChange={(e) => { setMemberSearch(e.target.value); setDropdownOpen(true); }}
              onFocus={() => setDropdownOpen(true)}
              className="flex-1 min-w-0 h-[46px] box-border border border-[#C5CDDD] rounded-[10px] px-[14px] text-[15px] text-[#0B1536] bg-white outline-none focus:border-[#1565E0]"
            />
            <button
              type="button"
              onClick={() => { if (filteredUsers.length > 0) addMember(filteredUsers[0].name); }}
              className="h-[46px] px-[16px] border-0 rounded-[999px] bg-[#1565E0] text-white text-[15px] font-medium"
            >{TEXTS.common.add}</button>
            {dropdownOpen && filteredUsers.length > 0 && (
              <div className="absolute top-[52px] left-0 z-10 w-full bg-white border border-[#DDE3EE] rounded-[12px] p-[6px] shadow-[0_10px_28px_rgba(11,21,54,.14)] max-h-[200px] overflow-y-auto">
                {filteredUsers.map((u) => (
                  <div key={u.id} onClick={() => addMember(u.name)} className="h-[42px] flex items-center px-[10px] text-[15px] rounded-[8px] cursor-pointer hover:bg-[#F3F5F9]">{u.name}</div>
                ))}
              </div>
            )}
          </div>
          {members.map((m) => (
            <div key={m} className="flex items-center justify-between min-h-[48px] border-b border-[#E3E8F1]">
              <span className="text-[15px]">{m}</span>
              <button type="button" onClick={() => removeMember(m)} className="h-[36px] px-[14px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[14px] font-medium">{TEXTS.common.remove}</button>
            </div>
          ))}
          <div className="flex gap-[10px] pb-[16px]">
            <button type="button" onClick={onCancel} className="flex-1 h-[48px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[15px] font-medium">{TEXTS.common.cancel}</button>
            <button type="button" onClick={handleSave} disabled={saving || !name.trim()} className="flex-[1.4] h-[48px] border-0 rounded-[999px] bg-[#1565E0] text-white text-[15px] font-medium disabled:opacity-60 whitespace-nowrap">{saving ? TEXTS.common.loading : TEXTS.admin.saveRoleButton}</button>
          </div>
        </div>
      </main>
    </div>
  );
}

/* ── Liste des rôles ─────────────────────────────────────────────── */
function RolesContent() {
  const { user: currentUser, isLoading } = useSession();
  const { locale } = useLocale();
  const router = useRouter();

  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [view, setView] = useState<"list" | "create" | "edit">("list");
  const [editingRole, setEditingRole] = useState<RoleItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RoleItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && !canAccessAdmin(currentUser)) {
      router.replace("/chat");
    }
  }, [currentUser, isLoading, router]);

  const loadData = useCallback(async () => {
    setLoadingData(true);
    try {
      const [roleSummaries, folderRows, userRows] = await Promise.all([
        listAdminRoles(),
        listKnowledgeFolders(),
        listAdminUsers(),
      ]);
      const detailedRoles = await Promise.all(
        roleSummaries.map((role) => getAdminRole(role.id)),
      );
      const folderById = new Map(folderRows.map((folder) => [folder.id, folder]));
      setRoles(
        detailedRoles.map((role) => mapRole(role, roleSummaries, folderById)),
      );
      setFolders(
        folderRows.map((folder) => ({
          id: String(folder.id),
          title: folder.name,
          documentsCount: folder.document_count,
          documents: [],
        })),
      );
      setUsers(userRows.map(mapRoleUser).filter((user) => user.status === "active"));
    } catch (error) {
      setToast(error instanceof Error ? error.message : TEXTS.toasts.operationFailed);
    } finally {
      setLoadingData(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale]);

  // The role and access data is intentionally loaded when this route mounts.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadData(); }, [loadData]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteAdminRole(Number(deleteTarget.id));
      setToast(TEXTS.toasts.roleDeleted);
      setDeleteTarget(null);
      await loadData();
    } finally {
      setDeleting(false);
    }
  };

  const handleSaved = async () => {
    setView("list");
    setEditingRole(null);
    await loadData();
  };

  if (view === "create" || view === "edit") {
    return (
      <div className="flex h-full min-w-0 flex-col">
        <RoleForm
          initial={editingRole ?? undefined}
          folders={folders}
          users={users}
          onCancel={() => { setView("list"); setEditingRole(null); }}
          onSaved={handleSaved}
          setToast={setToast}
        />
        {toast && <Toast message={toast} variant="success" onClose={() => setToast(null)} />}
      </div>
    );
  }

  return (
    <div className="flex h-full min-w-0 flex-col overflow-x-hidden">
        <div className="flex flex-wrap gap-[9px] p-[12px_16px] md:justify-end md:gap-[10px] md:px-[42px] md:pb-0">
            <button type="button" onClick={() => router.push("/admin/faq")} className="flex-1 md:flex-none h-[42px] md:h-[38px] px-[18px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[14.5px] font-medium whitespace-nowrap">{TEXTS.sidebar.admin.faq}</button>
            <button type="button" onClick={() => setView("create")} className="flex-1 md:flex-none h-[42px] md:h-[38px] px-[18px] border-0 rounded-[999px] bg-[#1565E0] text-white text-[14.5px] font-medium whitespace-nowrap flex items-center justify-center gap-[8px]">
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
              {TEXTS.admin.createRole}
            </button>
        </div>

        <main className="flex-1 overflow-y-auto">
          {loadingData ? (
            <div className="flex items-center justify-center h-32 text-[#566079]">{TEXTS.common.loading}</div>
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden md:block p-[34px_42px]">
                <div className="border border-[#DDE3EE] rounded-[16px] p-[6px_8px_4px]">
                  <table className="w-full border-collapse text-[15px]">
                    <thead>
                      <tr>
                        <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px] w-[196px]">{TEXTS.profile.roleLabel}</th>
                        <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px] w-[102px]">{TEXTS.admin.membersHeading}</th>
                        <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px] w-[192px]">{TEXTS.admin.accessibleFoldersLegend}</th>
                        <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px] w-[203px]">{TEXTS.admin.agendaManagementLabel}</th>
                        <th className="text-left font-normal text-[14px] text-[#566079] p-[15px_12px]">{TEXTS.common.actions}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {roles.map((role) => (
                        <tr key={role.id}>
                          <td className="p-[12px] border-t border-[#E3E8F1]">{translateRoleName(role.name)}</td>
                          <td className="p-[12px] border-t border-[#E3E8F1]">{role.membersCount}</td>
                          <td className="p-[12px] border-t border-[#E3E8F1]">{role.accessibleFoldersCount}</td>
                          <td className="p-[12px] border-t border-[#E3E8F1]">
                            <AgendaDropdown
                              value={role.agendaManagement}
                              onChange={async (v) => {
                                await updateAdminRole(Number(role.id), {
                                  name: role.name,
                                  can_manage_calendar: v,
                                  folder_ids: folders
                                    .filter((folder) => role.accessibleFolders.includes(folder.title))
                                    .map((folder) => Number(folder.id)),
                                });
                                await loadData();
                              }}
                            />
                          </td>
                          <td className="p-[12px] border-t border-[#E3E8F1]">
                            <div className="flex gap-[9px]">
                              <button type="button" onClick={() => { setEditingRole(role); setView("edit"); }} className="h-[38px] px-[16px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[14.5px] font-medium">{TEXTS.common.modify}</button>
                              <button type="button" onClick={() => setDeleteTarget(role)} className="h-[38px] px-[16px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[14.5px] font-medium">{TEXTS.common.delete}</button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile cards */}
              <div className="flex flex-col gap-[12px] p-[12px_16px] md:hidden">
                {roles.map((role) => (
                  <div key={role.id} className="border border-[#DDE3EE] rounded-[14px] p-[14px_16px] flex flex-col gap-[10px]">
                    <div className="leading-[1.45]">
                      <div className="text-[15.5px] font-bold">{translateRoleName(role.name)}</div>
                      <div className="text-[14.5px] text-[#566079]">{TEXTS.admin.membersAndFoldersCount(role.membersCount, role.accessibleFoldersCount)}</div>
                    </div>
                    <span className="text-[13px] text-[#566079]">{TEXTS.admin.agendaManagementLabel}</span>
                    <AgendaDropdown value={role.agendaManagement} onChange={async (v) => {
                      await updateAdminRole(Number(role.id), {
                        name: role.name,
                        can_manage_calendar: v,
                        folder_ids: folders
                          .filter((folder) => role.accessibleFolders.includes(folder.title))
                          .map((folder) => Number(folder.id)),
                      });
                      await loadData();
                    }} fullWidth />
                    <div className="flex gap-[9px]">
                      <button type="button" onClick={() => { setEditingRole(role); setView("edit"); }} className="flex-1 h-[40px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[14.5px] font-medium">{TEXTS.common.modify}</button>
                      <button type="button" onClick={() => setDeleteTarget(role)} className="flex-1 h-[40px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[14.5px] font-medium">{TEXTS.common.delete}</button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </main>
      {/* Modale suppression */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={TEXTS.admin.roleDeleteConfirmTitle}
        description={TEXTS.admin.roleDeleteConfirmDescription(deleteTarget?.membersCount ?? 0)}
        confirmLabel={TEXTS.modals.deleteRole.confirm}
        onConfirm={handleDelete}
        isLoading={deleting}
      />

      {toast && <Toast message={toast} variant="success" onClose={() => setToast(null)} />}
    </div>
  );
}

export default function RolesPage() {
  return (
    <Suspense fallback={null}>
      <RolesContent />
    </Suspense>
  );
}
