"use client";

import React, { useState, useEffect, useRef, Suspense } from "react";
import { useParams, useRouter } from "next/navigation";
import { useSession } from "@/lib/session";
import { TEXTS, translateRoleName } from "@/lib/texts";
import { useLocale } from "@/lib/locale";
import { formatEventDate, toLocalDateTimeInput } from "@/lib/format";
import Button from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import Toast from "@/components/ui/Toast";
import DateTimePicker from "@/components/DateTimePicker";
import {
  addEventParticipants,
  addEventReminder,
  deleteEvent,
  EventRecord,
  getEvent,
  removeEventParticipant,
  removeEventReminder,
  searchEventParticipants,
  updateEvent,
} from "@/services/api";

type EventItem = {
  id: string;
  organizerId: string;
  organizerName: string;
  title: string;
  description: string;
  date: string;
  location: string;
  participants: Array<{
    id: string;
    name: string;
    role: string;
    initials: string;
  }>;
  personalReminders: Array<{
    id: number;
    userId: string;
    label: string;
  }>;
};

function mapEvent(record: EventRecord): EventItem {
  return {
    id: String(record.id),
    organizerId: String(record.organizer_id),
    organizerName: record.organizer_name,
    title: record.title,
    description: record.description ?? "",
    date: record.starts_at,
    location: record.location ?? "",
    participants: (record.participants ?? []).map((participant) => ({
      id: String(participant.id),
      name: participant.full_name,
      role: participant.is_organizer ? TEXTS.agenda.organizerLabel : TEXTS.agenda.participantLabel,
      initials: participant.full_name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0] ?? "")
        .join("")
        .toUpperCase(),
    })),
    personalReminders: (record.reminders ?? [])
      .filter((reminder) => reminder.kind === "personal" && reminder.user_id !== null)
      .map((reminder) => ({
        id: reminder.id,
        userId: String(reminder.user_id),
        label: reminder.label,
      })),
  };
}

function parseReminderOffset(label: string, startsAt: string): number {
  const cleanLabel = label.trim();
  const before = cleanLabel.match(
    /^(\d+)\s+(?:hours?|heures?)(?:\(s\))?\s+(?:before|avant)$/i,
  );
  if (before) return Number(before[1]) * 60;
  const minutesBefore = cleanLabel.match(
    /^(\d+)\s+minutes?\s+(?:before|avant)$/i,
  );
  if (minutesBefore) return Number(minutesBefore[1]);
  const dayBefore = cleanLabel.match(
    /^(?:the day before|la veille)\s+(?:at|à)\s+(\d{1,2}):(\d{2})$/i,
  );
  if (dayBefore) {
    const eventDate = new Date(startsAt);
    const reminderDate = new Date(eventDate);
    reminderDate.setDate(reminderDate.getDate() - 1);
    reminderDate.setHours(Number(dayBefore[1]), Number(dayBefore[2]), 0, 0);
    return Math.round((eventDate.getTime() - reminderDate.getTime()) / 60_000);
  }
  throw new Error(TEXTS.agenda.invalidReminderOffset);
}

function EventDetailContent() {
  useLocale();
  const params = useParams();
  const router = useRouter();
  const { user, isLoading } = useSession();

  const eventId = typeof params.id === "string" ? params.id : Array.isArray(params.id) ? params.id[0] : "";

  const [event, setEvent] = useState<EventItem | null>(null);
  const [loadingEvent, setLoadingEvent] = useState(true);
  const [toast, setToast] = useState<{ message: string; variant: "success" | "error" } | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Organizer form state
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [saving, setSaving] = useState(false);

  // Participants
  const [addEmail, setAddEmail] = useState("");
  const [addingParticipant, setAddingParticipant] = useState(false);
  const [participantResults, setParticipantResults] = useState<
    Array<{ id: number; full_name: string; role_name: string }>
  >([]);
  const participantSearchRequest = useRef(0);

  // Reminders
  const [showAddReminder, setShowAddReminder] = useState(false);
  const [reminderLabel, setReminderLabel] = useState("");
  const [addingReminder, setAddingReminder] = useState(false);

  const isOrganizer = Boolean(user && event && user.id === event.organizerId);

  useEffect(() => {
    if (!eventId) return;
    let active = true;
    getEvent(Number(eventId))
      .then((record) => {
        if (!active) return;
        const ev = mapEvent(record);
        setEvent(ev);
        setEditTitle(ev.title);
        setEditDescription(ev.description);
        setEditDate(toLocalDateTimeInput(ev.date));
        setEditLocation(ev.location);
      })
      .catch((error: unknown) => {
        if (active) {
          setToast({
            message: error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
            variant: "error",
          });
        }
      })
      .finally(() => {
        if (active) setLoadingEvent(false);
      });
    return () => {
      active = false;
    };
  }, [eventId]);

  useEffect(() => {
    const query = addEmail.trim();
    if (!isOrganizer || !eventId || !query) {
      participantSearchRequest.current += 1;
      return;
    }

    const requestId = ++participantSearchRequest.current;
    const timer = window.setTimeout(() => {
      setAddingParticipant(true);
      searchEventParticipants(Number(eventId), query)
        .then((result) => {
          if (requestId !== participantSearchRequest.current) return;
          setParticipantResults(result.participants.slice(0, 4));
        })
        .catch(() => {
          if (requestId === participantSearchRequest.current) setParticipantResults([]);
        })
        .finally(() => {
          if (requestId === participantSearchRequest.current) setAddingParticipant(false);
        });
    }, 180);

    return () => window.clearTimeout(timer);
  }, [addEmail, eventId, isOrganizer]);

  if (isLoading || loadingEvent) {
    return (
      <div className="flex items-center justify-center h-full text-[#566079] text-sm">
        {TEXTS.common.loading}
      </div>
    );
  }

  if (!event) {
    return (
      <div className="flex items-center justify-center h-full text-[#566079] text-sm">
        {TEXTS.agenda.eventNotFound}
      </div>
    );
  }

  const myReminders = event.personalReminders.filter((r) => r.userId === user?.id);

  const handleAddEmailChange = (value: string) => {
    setAddEmail(value);
    setParticipantResults([]);
    setAddingParticipant(false);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await updateEvent(Number(eventId), {
        title: editTitle.trim(),
        description: editDescription.trim(),
        starts_at: new Date(editDate).toISOString(),
        location: editLocation.trim(),
      });
      setEvent(mapEvent(updated));
      setToast({ message: TEXTS.toasts.eventSaved, variant: "success" });
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : TEXTS.toasts.eventSaveFailed,
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteEvent(Number(eventId));
      router.push("/agenda");
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : TEXTS.toasts.eventDeleteFailed,
        variant: "error",
      });
      setDeleting(false);
    }
  };

  const handleAddParticipant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addEmail.trim()) return;
    const requestId = ++participantSearchRequest.current;
    setAddingParticipant(true);
    try {
      const result = await searchEventParticipants(Number(eventId), addEmail.trim());
      if (requestId !== participantSearchRequest.current) return;
      setParticipantResults(result.participants.slice(0, 4));
      if (result.participants.length === 0) {
        setToast({ message: TEXTS.toasts.inactiveAccount, variant: "error" });
      }
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : TEXTS.toasts.inactiveAccount,
        variant: "error",
      });
    } finally {
      if (requestId === participantSearchRequest.current) setAddingParticipant(false);
    }
  };

  const handleSelectParticipant = async (participantId: number) => {
    setAddingParticipant(true);
    try {
      const result = await addEventParticipants(Number(eventId), [participantId]);
      setEvent(mapEvent(result.event));
      setParticipantResults([]);
      setAddEmail("");
      setToast({ message: TEXTS.toasts.participantAdded, variant: "success" });
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : TEXTS.toasts.participantAdded,
        variant: "error",
      });
    } finally {
      setAddingParticipant(false);
    }
  };

  const handleRemoveParticipant = async (userId: string) => {
    try {
      await removeEventParticipant(Number(eventId), Number(userId));
      const updated = await getEvent(Number(eventId));
      setEvent(mapEvent(updated));
    } catch (error) {
      setToast({
        message:
          error instanceof Error ? error.message : TEXTS.toasts.participantRemovalFailed,
        variant: "error",
      });
    }
  };

  const handleAddReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !reminderLabel.trim()) return;
    setAddingReminder(true);
    try {
      const offsetMinutes = parseReminderOffset(reminderLabel, event.date);
      const result = await addEventReminder(Number(eventId), offsetMinutes);
      setEvent((current) =>
        current
          ? {
              ...current,
              personalReminders: result.reminders
                .filter((reminder) => reminder.kind === "personal" && reminder.user_id !== null)
                .map((reminder) => ({
                  id: reminder.id,
                  userId: String(reminder.user_id),
                  label: reminder.label,
                })),
            }
          : current,
      );
      setReminderLabel("");
      setShowAddReminder(false);
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : TEXTS.toasts.reminderSaveFailed,
        variant: "error",
      });
    } finally {
      setAddingReminder(false);
    }
  };

  const handleRemoveReminder = async (reminderId: number) => {
    if (!user) return;
    try {
      await removeEventReminder(Number(eventId), reminderId);
      setEvent((current) =>
        current
          ? {
              ...current,
              personalReminders: current.personalReminders.filter(
                (reminder) => reminder.id !== reminderId,
              ),
            }
          : current,
      );
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : TEXTS.toasts.reminderSaveFailed,
        variant: "error",
      });
    }
  };

  const inputClass =
    "w-full h-[46px] border border-[#DDE3EE] rounded-[10px] px-[14px] text-[14.5px] text-[#0B1536] placeholder-[#A0A9BA] focus:outline-none focus:border-[#1565E0] focus:ring-1 focus:ring-[#1565E0] bg-white box-border";
  return (
    <div className="flex flex-col h-full bg-white overflow-hidden">
      {/* Toast */}
      {toast && (
        <Toast
          message={toast.message}
          variant={toast.variant}
          onClose={() => setToast(null)}
        />
      )}

      {/* Delete confirmation modal */}
      <Modal
        isOpen={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        title={TEXTS.agenda.deleteConfirmTitle}
        description={TEXTS.agenda.deleteConfirmDescription}
        confirmLabel={TEXTS.common.delete}
        onConfirm={handleDelete}
        isLoading={deleting}
      />

      {/* Mobile header */}
      <div className="flex md:hidden items-center gap-2 px-4 py-3 border-b border-[#DDE3EE] flex-shrink-0">
        <button
          type="button"
          aria-label={TEXTS.agenda.backAriaLabel}
          onClick={() => router.push("/agenda")}
          className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-[#E4EEFD] transition-colors flex-shrink-0"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="#0B1536" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-[15px] font-bold text-[#0B1536] flex-1 text-center truncate">{event.title}</h1>
        <div className="w-9" />
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center gap-3 px-[42px] py-[18px] border-b border-[#DDE3EE] flex-shrink-0">
        <button
          type="button"
          aria-label={TEXTS.agenda.backAriaLabel}
          onClick={() => router.push("/agenda")}
          className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-[#E4EEFD] transition-colors"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="#0B1536" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-[18px] font-bold text-[#0B1536] m-0">{event.title}</h1>
      </div>

      {/* Participant banner */}
      {!isOrganizer && (
        <div className="mx-4 md:mx-[42px] mt-4 flex items-center gap-3 bg-[#F3F7FE] border border-[#C9DBFA] rounded-[12px] px-4 h-[52px] flex-shrink-0">
          <svg viewBox="0 0 24 24" fill="none" stroke="#1565E0" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5 flex-shrink-0">
            <path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z" />
            <path d="M10 21a2 2 0 0 0 4 0" />
          </svg>
          <span className="text-[14px] text-[#0F4FB8] font-medium">
            {event.organizerName} {TEXTS.agenda.addedBannerPrefix}
          </span>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 overflow-y-auto">
        {/* Desktop two-column */}
        <div className="hidden md:flex gap-[34px] px-[42px] py-[28px]">
          {/* Left: Details */}
          <div className="flex-1 flex flex-col gap-5">
            <h2 className="text-[16px] font-bold text-[#0B1536] m-0">{TEXTS.agenda.detailsTitle}</h2>

            {isOrganizer ? (
              <>
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-medium text-[#0B1536]">{TEXTS.agenda.titleLabel}</label>
                  <input className={inputClass} type="text" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-medium text-[#0B1536]">{TEXTS.agenda.descriptionLabel}</label>
                  <textarea className={`${inputClass} h-[84px] resize-none py-[10px]`} value={editDescription} onChange={(e) => setEditDescription(e.target.value)} />
                </div>
                <DateTimePicker
                  label={TEXTS.agenda.dateLabel}
                  placeholder={TEXTS.agenda.datePlaceholder}
                  value={editDate}
                  onChange={setEditDate}
                />
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-medium text-[#0B1536]">{TEXTS.agenda.locationLabel}</label>
                  <input className={inputClass} type="text" value={editLocation} onChange={(e) => setEditLocation(e.target.value)} placeholder={TEXTS.agenda.locationPlaceholder} />
                </div>
                <div className="flex gap-3 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setShowDeleteModal(true)}
                    className="text-[13.5px] text-[#A11D1D] underline underline-offset-2 cursor-pointer bg-transparent border-0 p-0"
                  >
                    {TEXTS.agenda.deleteEventButton}
                  </button>
                  <div className="flex-1" />
                  <Button variant="primary" size="md" onClick={handleSave} disabled={saving}>
                    {saving ? TEXTS.common.loading : TEXTS.agenda.saveButton}
                  </Button>
                </div>
              </>
            ) : (
              <div className="flex flex-col border border-[#DDE3EE] rounded-[12px] overflow-hidden">
                <ReadonlyField label={TEXTS.agenda.descriptionLabel} value={event.description || "—"} />
                <ReadonlyField label={TEXTS.agenda.dateFieldLabel} value={formatEventDate(event.date)} />
                <ReadonlyField label={TEXTS.agenda.locationFieldLabel} value={event.location || "—"} />
                <ReadonlyField label={TEXTS.agenda.organizerFieldLabel} value={event.organizerName} last />
              </div>
            )}
          </div>

          {/* Right: Participants + Reminders */}
          <div className="w-[420px] flex-shrink-0 flex flex-col gap-6">
            <ParticipantsSection
              event={event}
              isOrganizer={isOrganizer}
              addEmail={addEmail}
              addingParticipant={addingParticipant}
              participantResults={participantResults}
              onAddEmailChange={handleAddEmailChange}
              onAddParticipant={handleAddParticipant}
              onSelectParticipant={handleSelectParticipant}
              onRemoveParticipant={handleRemoveParticipant}
            />
            <RemindersSection
              myReminders={myReminders}
              showAddReminder={showAddReminder}
              reminderLabel={reminderLabel}
              addingReminder={addingReminder}
              onToggleAddReminder={() => setShowAddReminder((v) => !v)}
              onReminderLabelChange={setReminderLabel}
              onAddReminder={handleAddReminder}
              onRemoveReminder={handleRemoveReminder}
            />
          </div>
        </div>

        {/* Mobile stacked */}
        <div className="flex flex-col md:hidden px-4 py-5 gap-6">
          {/* Details */}
          <section>
            <h2 className="text-[15px] font-bold text-[#0B1536] mb-3">{TEXTS.agenda.detailsTitle}</h2>
            {isOrganizer ? (
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-medium text-[#0B1536]">{TEXTS.agenda.titleLabel}</label>
                  <input className={inputClass} type="text" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-medium text-[#0B1536]">{TEXTS.agenda.descriptionLabel}</label>
                  <textarea className={`${inputClass} h-[84px] resize-none py-[10px]`} value={editDescription} onChange={(e) => setEditDescription(e.target.value)} />
                </div>
                <DateTimePicker
                  label={TEXTS.agenda.dateLabel}
                  placeholder={TEXTS.agenda.datePlaceholder}
                  value={editDate}
                  onChange={setEditDate}
                />
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-medium text-[#0B1536]">{TEXTS.agenda.locationLabel}</label>
                  <input className={inputClass} type="text" value={editLocation} onChange={(e) => setEditLocation(e.target.value)} placeholder={TEXTS.agenda.locationPlaceholder} />
                </div>
                <Button variant="primary" size="mobile" fullWidth onClick={handleSave} disabled={saving}>
                  {saving ? TEXTS.common.loading : TEXTS.agenda.saveButton}
                </Button>
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(true)}
                  className="text-[13.5px] text-[#A11D1D] underline underline-offset-2 cursor-pointer bg-transparent border-0 p-0 self-start"
                >
                  {TEXTS.agenda.deleteEventButton}
                </button>
              </div>
            ) : (
              <div className="flex flex-col border border-[#DDE3EE] rounded-[12px] overflow-hidden">
                <ReadonlyField label={TEXTS.agenda.descriptionLabel} value={event.description || "—"} />
                <ReadonlyField label={TEXTS.agenda.dateFieldLabel} value={formatEventDate(event.date)} />
                <ReadonlyField label={TEXTS.agenda.locationFieldLabel} value={event.location || "—"} />
                <ReadonlyField label={TEXTS.agenda.organizerFieldLabel} value={event.organizerName} last />
              </div>
            )}
          </section>

          <ParticipantsSection
            event={event}
            isOrganizer={isOrganizer}
            addEmail={addEmail}
            addingParticipant={addingParticipant}
            participantResults={participantResults}
            onAddEmailChange={handleAddEmailChange}
            onAddParticipant={handleAddParticipant}
            onSelectParticipant={handleSelectParticipant}
            onRemoveParticipant={handleRemoveParticipant}
          />
          <RemindersSection
            myReminders={myReminders}
            showAddReminder={showAddReminder}
            reminderLabel={reminderLabel}
            addingReminder={addingReminder}
            onToggleAddReminder={() => setShowAddReminder((v) => !v)}
            onReminderLabelChange={setReminderLabel}
            onAddReminder={handleAddReminder}
            onRemoveReminder={handleRemoveReminder}
          />
        </div>
      </div>
    </div>
  );
}

function ReadonlyField({ label, value, last = false }: { label: string; value: string; last?: boolean }) {
  return (
    <div className={`flex flex-col gap-[2px] px-[16px] py-[12px] ${!last ? "border-b border-[#DDE3EE]" : ""}`}>
      <span className="text-[12px] text-[#8A95A8] font-medium">{label}</span>
      <span className="text-[14.5px] text-[#0B1536]">{value}</span>
    </div>
  );
}

interface ParticipantsSectionProps {
  event: EventItem;
  isOrganizer: boolean;
  addEmail: string;
  addingParticipant: boolean;
  participantResults: Array<{ id: number; full_name: string; role_name: string }>;
  onAddEmailChange: (v: string) => void;
  onAddParticipant: (e: React.FormEvent) => void;
  onSelectParticipant: (participantId: number) => void;
  onRemoveParticipant: (userId: string) => void;
}

function ParticipantsSection({
  event,
  isOrganizer,
  addEmail,
  addingParticipant,
  participantResults,
  onAddEmailChange,
  onAddParticipant,
  onSelectParticipant,
  onRemoveParticipant,
}: ParticipantsSectionProps) {
  return (
    <section>
      <h2 className="text-[15px] md:text-[16px] font-bold text-[#0B1536] mb-2">{TEXTS.agenda.participantsTitle}</h2>
      {isOrganizer && (
        <p className="text-[13px] text-[#566079] mb-3">{TEXTS.agenda.participantsNote}</p>
      )}
      {isOrganizer && (
        <form onSubmit={onAddParticipant} className="flex gap-2 mb-3">
          <input
            type="search"
            aria-label={TEXTS.agenda.addParticipantAriaLabel}
            className="flex-1 h-[46px] border border-[#DDE3EE] rounded-[10px] px-[14px] text-[14.5px] text-[#0B1536] placeholder-[#A0A9BA] focus:outline-none focus:border-[#1565E0] focus:ring-1 focus:ring-[#1565E0] bg-white box-border"
            placeholder={TEXTS.agenda.addParticipantPlaceholder}
            value={addEmail}
            onChange={(e) => onAddEmailChange(e.target.value)}
          />
          <Button variant="primary" size="md" type="submit" disabled={addingParticipant || !addEmail.trim()}>
            {addingParticipant ? TEXTS.common.loading : TEXTS.agenda.addParticipantButton}
          </Button>
        </form>
      )}
      {participantResults.length > 0 && (
        <div className="mb-3 rounded-[12px] border border-[#DDE3EE]">
          {participantResults.map((participant) => (
            <button
              key={participant.id}
              type="button"
              onClick={() => onSelectParticipant(participant.id)}
              className="flex w-full items-center justify-between border-0 border-b border-[#DDE3EE] bg-white px-3 py-2 text-left last:border-b-0"
            >
              <span className="text-[14px] font-medium text-[#0B1536]">
                {participant.full_name}
              </span>
              <span className="text-[12px] text-[#566079]">{translateRoleName(participant.role_name)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="border border-[#DDE3EE] rounded-[12px] overflow-hidden">
        {event.participants.map((p, idx) => (
          <div
            key={p.id}
            className={`flex items-center gap-3 px-[16px] min-h-[56px] ${idx < event.participants.length - 1 ? "border-b border-[#DDE3EE]" : ""}`}
          >
            <div className="w-8 h-8 rounded-full bg-[#E4EEFD] flex items-center justify-center text-[12px] font-bold text-[#0F4FB8] flex-shrink-0">
              {p.initials}
            </div>
            <div className="flex flex-col flex-1 min-w-0">
              <span className="text-[14px] font-semibold text-[#0B1536] truncate">{p.name}</span>
              <span className="text-[12px] text-[#566079]">{p.role}</span>
            </div>
            {isOrganizer && p.role === "Participant" && (
              <button
                type="button"
                onClick={() => onRemoveParticipant(p.id)}
                className="text-[13px] text-[#566079] hover:text-[#A11D1D] transition-colors cursor-pointer bg-transparent border-0 p-0 flex-shrink-0"
              >
                {TEXTS.agenda.removeButton}
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

interface RemindersSectionProps {
  myReminders: { id: number; userId: string; label: string }[];
  showAddReminder: boolean;
  reminderLabel: string;
  addingReminder: boolean;
  onToggleAddReminder: () => void;
  onReminderLabelChange: (v: string) => void;
  onAddReminder: (e: React.FormEvent) => void;
  onRemoveReminder: (reminderId: number) => void;
}

function RemindersSection({
  myReminders,
  showAddReminder,
  reminderLabel,
  addingReminder,
  onToggleAddReminder,
  onReminderLabelChange,
  onAddReminder,
  onRemoveReminder,
}: RemindersSectionProps) {
  return (
    <section>
      <h2 className="text-[15px] md:text-[16px] font-bold text-[#0B1536] mb-3">{TEXTS.agenda.remindersTitle}</h2>

      {/* Global reminder */}
      <div className="border border-[#DDE3EE] rounded-[12px] overflow-hidden mb-3">
        <div className="flex items-center gap-3 px-[16px] min-h-[56px]">
          <svg viewBox="0 0 24 24" fill="none" stroke="#566079" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 flex-shrink-0">
            <path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z" />
            <path d="M10 21a2 2 0 0 0 4 0" />
          </svg>
          <span className="text-[14px] text-[#0B1536] flex-1">{TEXTS.agenda.globalReminderLabel}</span>
          <span className="text-[12px] text-[#566079] border border-[#DDE3EE] rounded-full px-[10px] py-[2px]">
            {TEXTS.agenda.globalReminderBadge}
          </span>
        </div>
      </div>

      {/* Personal reminders */}
      <p className="text-[13px] font-medium text-[#0B1536] mb-2">{TEXTS.agenda.personalRemindersLabel}</p>
      {myReminders.length > 0 && (
        <div className="border border-[#DDE3EE] rounded-[12px] overflow-hidden mb-2">
          {myReminders.map((r, idx) => (
            <div key={r.id} className={`flex items-center gap-3 px-[16px] min-h-[52px] ${idx < myReminders.length - 1 ? "border-b border-[#DDE3EE]" : ""}`}>
              <span className="text-[14px] text-[#0B1536] flex-1">{r.label}</span>
              <button
                type="button"
                onClick={() => onRemoveReminder(r.id)}
                className="text-[13px] text-[#566079] hover:text-[#A11D1D] transition-colors cursor-pointer bg-transparent border-0 p-0"
              >
                {TEXTS.agenda.deleteReminderButton}
              </button>
            </div>
          ))}
        </div>
      )}

      {showAddReminder ? (
        <form onSubmit={onAddReminder} className="flex gap-2 mt-1">
          <input
            type="text"
            aria-label={TEXTS.agenda.addReminderLabel}
            placeholder={TEXTS.agenda.addReminderPlaceholder}
            value={reminderLabel}
            onChange={(e) => onReminderLabelChange(e.target.value)}
            className="flex-1 h-[40px] border border-[#DDE3EE] rounded-[10px] px-[12px] text-[14px] text-[#0B1536] placeholder-[#A0A9BA] focus:outline-none focus:border-[#1565E0] focus:ring-1 focus:ring-[#1565E0] bg-white box-border"
          />
          <Button variant="primary" size="md" type="submit" disabled={addingReminder || !reminderLabel.trim()}>
            {TEXTS.common.add}
          </Button>
          <Button variant="outline" size="md" type="button" onClick={onToggleAddReminder}>
            {TEXTS.common.cancel}
          </Button>
        </form>
      ) : (
        <button
          type="button"
          onClick={onToggleAddReminder}
          className="inline-flex items-center gap-2 text-[13.5px] text-[#1565E0] font-medium cursor-pointer bg-transparent border-0 p-0 hover:text-[#0F4FB8] transition-colors"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
            <path d="M12 5v14M5 12h14" />
          </svg>
          {TEXTS.agenda.addReminderButton}
        </button>
      )}
    </section>
  );
}

export default function EventDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center h-full text-[#566079] text-sm">
          {TEXTS.common.loading}
        </div>
      }
    >
      <EventDetailContent />
    </Suspense>
  );
}
