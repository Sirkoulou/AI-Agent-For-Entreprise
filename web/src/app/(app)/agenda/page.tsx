"use client";

import React, { useState, useEffect, useRef, Suspense } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/session";
import { TEXTS, translateRoleName } from "@/lib/texts";
import { useLocale } from "@/lib/locale";
import { canManageAgenda } from "@/lib/permissions";
import { formatEventDate } from "@/lib/format";
import { Button, Input, Toast } from "@/components/ui";
import DateTimePicker from "@/components/DateTimePicker";
import {
  createEvent,
  listCreationEventParticipantGroups,
  listEvents,
  searchCreationEventParticipants,
} from "@/services/api";
import type {
  EventParticipantGroupOption,
  EventParticipantOption,
  EventRecord,
} from "@/services/api";

function AgendaContent() {
  useLocale();
  const { user, isLoading } = useSession();
  const router = useRouter();

  const [events, setEvents] = useState<EventRecord[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dateValue, setDateValue] = useState("");
  const [location, setLocation] = useState("");
  const [titleError, setTitleError] = useState("");
  const [descriptionError, setDescriptionError] = useState("");
  const [dateError, setDateError] = useState("");
  const [participantError, setParticipantError] = useState("");
  const [participantQuery, setParticipantQuery] = useState("");
  const [participantResults, setParticipantResults] = useState<EventParticipantOption[]>([]);
  const [selectedParticipants, setSelectedParticipants] = useState<EventParticipantOption[]>([]);
  const [participantGroups, setParticipantGroups] = useState<EventParticipantGroupOption[]>([]);
  const [selectedRoleIds, setSelectedRoleIds] = useState<number[]>([]);
  const [hasSearchedParticipants, setHasSearchedParticipants] = useState(false);
  const [searchingParticipants, setSearchingParticipants] = useState(false);
  const participantSearchRequest = useRef(0);
  const [loadingParticipantGroups, setLoadingParticipantGroups] = useState(true);
  const [creating, setCreating] = useState(false);
  const [toast, setToast] = useState<{ message: string; variant: "success" | "error" } | null>(null);
  const [showMobileForm, setShowMobileForm] = useState(false);

  useEffect(() => {
    let active = true;
    listEvents()
      .then(({ events: currentEvents }) => {
        if (active) setEvents(currentEvents);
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
        if (active) setLoadingEvents(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const canManage = !isLoading && canManageAgenda(user);

  useEffect(() => {
    if (!canManage) return;
    let active = true;
    listCreationEventParticipantGroups()
      .then(({ groups }) => {
        if (active) setParticipantGroups(groups);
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
        if (active) setLoadingParticipantGroups(false);
      });
    return () => {
      active = false;
    };
  }, [canManage]);

  const handleSearchParticipants = async () => {
    const query = participantQuery.trim();
    if (!query) {
      setParticipantResults([]);
      setHasSearchedParticipants(false);
      setToast({
        message: TEXTS.agenda.participantSearchRequired,
        variant: "error",
      });
      return;
    }

    const requestId = ++participantSearchRequest.current;
    setSearchingParticipants(true);
    try {
      const { participants } = await searchCreationEventParticipants(query);
      if (requestId === participantSearchRequest.current) {
        setParticipantResults(participants.slice(0, 4));
        setHasSearchedParticipants(true);
      }
    } catch (error) {
      if (requestId === participantSearchRequest.current) {
        setToast({
          message: error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
          variant: "error",
        });
      }
    } finally {
      if (requestId === participantSearchRequest.current) setSearchingParticipants(false);
    }
  };

  useEffect(() => {
    const query = participantQuery.trim();
    if (!query) {
      participantSearchRequest.current += 1;
      return;
    }

    const requestId = ++participantSearchRequest.current;
    const timer = window.setTimeout(() => {
      setSearchingParticipants(true);
      searchCreationEventParticipants(query)
        .then(({ participants }) => {
          if (requestId !== participantSearchRequest.current) return;
          setParticipantResults(participants.slice(0, 4));
          setHasSearchedParticipants(true);
        })
        .catch(() => {
          if (requestId !== participantSearchRequest.current) return;
          setParticipantResults([]);
          setHasSearchedParticipants(true);
        })
        .finally(() => {
          if (requestId === participantSearchRequest.current) setSearchingParticipants(false);
        });
    }, 180);

    return () => window.clearTimeout(timer);
  }, [participantQuery]);

  const handleSelectParticipant = (participant: EventParticipantOption) => {
    setSelectedParticipants((current) =>
      current.some((selected) => selected.id === participant.id)
        ? current
        : [...current, participant],
    );
    setParticipantError("");
    setParticipantResults((current) =>
      current.filter((result) => result.id !== participant.id),
    );
  };

  const handleRemoveParticipant = (participantId: number) => {
    setSelectedParticipants((current) =>
      current.filter((participant) => participant.id !== participantId),
    );
  };

  const handleToggleRole = (roleId: number) => {
    setSelectedRoleIds((current) =>
      current.includes(roleId)
        ? current.filter((selectedRoleId) => selectedRoleId !== roleId)
        : [...current, roleId],
    );
    setParticipantError("");
  };

  const handleParticipantQueryChange = (query: string) => {
    setParticipantQuery(query);
    setParticipantResults([]);
    setHasSearchedParticipants(false);
    setSearchingParticipants(false);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();

    let hasError = false;
    if (!title.trim()) {
      setTitleError(TEXTS.agenda.titleRequired);
      hasError = true;
    } else {
      setTitleError("");
    }
    if (!description.trim()) {
      setDescriptionError(TEXTS.agenda.descriptionRequired);
      hasError = true;
    } else {
      setDescriptionError("");
    }

    if (!dateValue.trim()) {
      setDateError(TEXTS.agenda.dateRequired);
      hasError = true;
    } else {
      setDateError("");
    }

    if (selectedParticipants.length === 0 && selectedRoleIds.length === 0) {
      setParticipantError(TEXTS.agenda.participantsRequired);
      hasError = true;
    } else {
      setParticipantError("");
    }

    if (hasError || !user) return;

    setCreating(true);
    try {
      await createEvent({
        title: title.trim(),
        description: description.trim(),
        starts_at: new Date(dateValue).toISOString(),
        location: location.trim(),
        participant_ids: selectedParticipants.map((participant) => participant.id),
        participant_role_ids: selectedRoleIds,
      });

      // 2) après création : vide le formulaire, rafraîchit la liste, montre un toast de succès ;
      setTitle("");
      setDescription("");
      setDescriptionError("");
      setDateValue("");
      setLocation("");
      setParticipantQuery("");
      setParticipantResults([]);
      setSelectedParticipants([]);
      setSelectedRoleIds([]);
      setHasSearchedParticipants(false);
      setParticipantError("");
      setTitleError("");
      setDateError("");
      setShowMobileForm(false);

      // Refetch events
      listEvents()
        .then(({ events: currentEvents }) => {
          setEvents(currentEvents);
        })
        .catch((error: unknown) => {
          setToast({
            message: error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
            variant: "error",
          });
        });

      setToast({
        message: TEXTS.toasts.eventCreated,
        variant: "success",
      });
    } catch (error) {
      setToast({
        message:
          error instanceof Error ? error.message : TEXTS.toasts.eventCreationFailed,
        variant: "error",
      });
    } finally {
      // 1) le bouton « Créer l'événement » reste en « Chargement… » : remets l'état de chargement à false dans un finally ;
      setCreating(false);
    }
  };

  if (isLoading || loadingEvents) {
    return (
      <div className="flex items-center justify-center h-full text-[#566079] text-sm">
        {TEXTS.common.loading}
      </div>
    );
  }

  const participantFormProps = {
    participantError,
    participantQuery,
    participantResults,
    selectedParticipants,
    participantGroups,
    selectedRoleIds,
    hasSearchedParticipants,
    searchingParticipants,
    loadingParticipantGroups,
    onParticipantQueryChange: handleParticipantQueryChange,
    onSearchParticipants: handleSearchParticipants,
    onSelectParticipant: handleSelectParticipant,
    onRemoveParticipant: handleRemoveParticipant,
    onToggleRole: handleToggleRole,
  };

  return (
    <div className="flex flex-col h-full bg-white">
      {toast && (
        <Toast message={toast.message} variant={toast.variant} onClose={() => setToast(null)} />
      )}

      {/* Desktop layout */}
      <div className="hidden md:flex gap-[34px] p-[34px_42px] h-full">
        <div className="w-[529px] flex-shrink-0 flex flex-col gap-5">
          <h2 className="text-[17px] font-bold text-[#0B1536] m-0">{TEXTS.agenda.thisWeek}</h2>
          {events.length === 0 && (
            <p className="text-[14px] text-[#566079]">{TEXTS.agenda.noEvents}</p>
          )}
          {events.map((evt) => (
            <EventCard key={evt.id} event={evt} onManage={() => router.push(`/agenda/${evt.id}`)} />
          ))}
        </div>
        {canManage && (
          <div className="w-[416px] max-h-[calc(100vh-124px)] flex-shrink-0 overflow-y-auto border border-[#DDE3EE] rounded-[16px] p-[22px] self-start">
            <NewEventForm
              title={title}
              description={description}
              descriptionError={descriptionError}
              dateValue={dateValue}
              location={location}
              creating={creating}
              titleError={titleError}
              dateError={dateError}
              onTitleChange={(v) => {
                setTitle(v);
                if (titleError && v.trim()) setTitleError("");
              }}
              onDescriptionChange={(value) => {
                setDescription(value);
                if (descriptionError && value.trim()) setDescriptionError("");
              }}
              onDateChange={(v) => {
                setDateValue(v);
                if (dateError && v.trim()) setDateError("");
              }}
              onLocationChange={setLocation}
              onSubmit={handleCreate}
              {...participantFormProps}
            />
          </div>
        )}
      </div>

      {/* Mobile layout */}
      <div className="flex flex-col md:hidden h-full overflow-y-auto pb-[80px]">
        <div className="p-4 border-b border-[#DDE3EE]">
          <h2 className="text-[17px] font-bold text-[#0B1536] m-0">{TEXTS.agenda.thisWeek}</h2>
        </div>
        <div className="flex flex-col gap-3 p-4">
          {events.length === 0 && (
            <p className="text-[14px] text-[#566079]">{TEXTS.agenda.noEvents}</p>
          )}
          {events.map((evt) => (
            <EventCard key={evt.id} event={evt} onManage={() => router.push(`/agenda/${evt.id}`)} />
          ))}
        </div>
        {canManage && (
          <div className="fixed bottom-0 left-0 right-0 p-4 bg-white border-t border-[#DDE3EE] z-10">
            <Button variant="primary" fullWidth className="h-[48px] text-[15px]" onClick={() => setShowMobileForm(true)}>
              {TEXTS.agenda.newEvent}
            </Button>
          </div>
        )}
      </div>

      {/* Mobile full-screen form sheet */}
      {showMobileForm && (
        <div className="fixed inset-0 z-50 bg-white flex flex-col md:hidden">
          <div className="flex items-center gap-3 p-4 border-b border-[#DDE3EE] flex-shrink-0">
            <button
              type="button"
              aria-label={TEXTS.agenda.backAriaLabel}
              onClick={() => setShowMobileForm(false)}
              className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-[#E4EEFD] transition-colors"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="#0B1536" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
                <path d="M19 12H5M12 19l-7-7 7-7" />
              </svg>
            </button>
            <h2 className="text-[16px] font-bold text-[#0B1536] m-0 flex-1 text-center">{TEXTS.agenda.newEvent}</h2>
            <div className="w-9" />
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            <NewEventForm
              title={title}
              description={description}
              descriptionError={descriptionError}
              dateValue={dateValue}
              location={location}
              creating={creating}
              titleError={titleError}
              dateError={dateError}
              onTitleChange={(v) => {
                setTitle(v);
                if (titleError && v.trim()) setTitleError("");
              }}
              onDescriptionChange={(value) => {
                setDescription(value);
                if (descriptionError && value.trim()) setDescriptionError("");
              }}
              onDateChange={(v) => {
                setDateValue(v);
                if (dateError && v.trim()) setDateError("");
              }}
              onLocationChange={setLocation}
              onSubmit={handleCreate}
              {...participantFormProps}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function EventCard({ event, onManage }: { event: EventRecord; onManage: () => void }) {
  return (
    <div className="border border-[#DDE3EE] rounded-[14px] p-[16px_20px] flex flex-col gap-2">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1 flex-1 min-w-0">
          <span className="text-[15px] font-semibold text-[#0B1536] truncate">{event.title}</span>
          <span className="text-[13px] text-[#566079]">{formatEventDate(event.starts_at)}</span>
          {event.description && (
            <span className="text-[13px] text-[#566079]">{event.description}</span>
          )}
        </div>
        <span className="flex-shrink-0 inline-flex items-center border border-[#C9DBFA] bg-[#F3F7FE] text-[#0F4FB8] rounded-full text-[12px] font-medium px-[10px] h-[24px]">
          {TEXTS.agenda.reminderH1}
        </span>
      </div>
      {event.location && (
        <span className="text-[13px] text-[#566079] truncate">{event.location}</span>
      )}
      <div className="flex justify-end mt-1">
        <Button variant="outline" size="md" onClick={onManage}>{TEXTS.agenda.manage}</Button>
      </div>
    </div>
  );
}

interface NewEventFormProps {
  title: string;
  description: string;
  descriptionError?: string;
  dateValue: string;
  location: string;
  creating: boolean;
  titleError?: string;
  dateError?: string;
  participantError: string;
  participantQuery: string;
  participantResults: EventParticipantOption[];
  selectedParticipants: EventParticipantOption[];
  participantGroups: EventParticipantGroupOption[];
  selectedRoleIds: number[];
  hasSearchedParticipants: boolean;
  searchingParticipants: boolean;
  loadingParticipantGroups: boolean;
  onTitleChange: (v: string) => void;
  onDescriptionChange: (v: string) => void;
  onDateChange: (v: string) => void;
  onLocationChange: (v: string) => void;
  onParticipantQueryChange: (v: string) => void;
  onSearchParticipants: () => void;
  onSelectParticipant: (participant: EventParticipantOption) => void;
  onRemoveParticipant: (participantId: number) => void;
  onToggleRole: (roleId: number) => void;
  onSubmit: (e: React.FormEvent) => void;
}

function NewEventForm({
  title,
  description,
  descriptionError,
  dateValue,
  location,
  creating,
  titleError,
  dateError,
  participantError,
  participantQuery,
  participantResults,
  selectedParticipants,
  participantGroups,
  selectedRoleIds,
  hasSearchedParticipants,
  searchingParticipants,
  loadingParticipantGroups,
  onTitleChange,
  onDescriptionChange,
  onDateChange,
  onLocationChange,
  onParticipantQueryChange,
  onSearchParticipants,
  onSelectParticipant,
  onRemoveParticipant,
  onToggleRole,
  onSubmit,
}: NewEventFormProps) {
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <h3 className="text-[16px] font-bold text-[#0B1536] m-0">{TEXTS.agenda.newEvent}</h3>
      <Input
        label={TEXTS.agenda.titleLabel}
        placeholder={TEXTS.agenda.titlePlaceholder}
        value={title}
        onChange={(e) => onTitleChange(e.target.value)}
        error={titleError}
      />
      <label className="flex flex-col gap-1 text-[13px] font-medium text-[#0B1536]">
        {TEXTS.agenda.descriptionLabel}
        <textarea
          aria-label={TEXTS.agenda.descriptionLabel}
          placeholder={TEXTS.agenda.descriptionPlaceholder}
          value={description}
          onChange={(event) => onDescriptionChange(event.target.value)}
          required
          aria-invalid={Boolean(descriptionError)}
          aria-describedby={descriptionError ? "event-description-error" : undefined}
          className="min-h-[84px] resize-none rounded-[10px] border border-[#C5CDDD] bg-white px-3 py-2 text-[14px] text-[#0B1536] outline-none focus:border-[#1565E0]"
        />
        {descriptionError && (
          <span id="event-description-error" className="text-[12px] text-[#B42318]">
            {descriptionError}
          </span>
        )}
      </label>
      <DateTimePicker
        label={TEXTS.agenda.dateLabel}
        placeholder={TEXTS.agenda.datePlaceholder}
        value={dateValue}
        onChange={onDateChange}
        error={dateError}
      />
      <Input
        label={TEXTS.agenda.locationLabel}
        placeholder={TEXTS.agenda.locationPlaceholder}
        value={location}
        onChange={(e) => onLocationChange(e.target.value)}
      />
      <section className="flex flex-col gap-3" aria-labelledby="event-participants-label">
        <h4
          id="event-participants-label"
          className="text-[13px] font-medium text-[#0B1536] m-0"
        >
          {TEXTS.agenda.participantsLabel}
        </h4>
        <p className="text-[12px] leading-[1.4] text-[#566079] m-0">
          {TEXTS.agenda.participantGroupsNote}
        </p>
        <div className="flex gap-2">
          <Input
            aria-label={TEXTS.agenda.participantSearchPlaceholder}
            placeholder={TEXTS.agenda.participantSearchPlaceholder}
            value={participantQuery}
            onChange={(event) => onParticipantQueryChange(event.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-[44px]"
            disabled={searchingParticipants}
            onClick={onSearchParticipants}
          >
            {searchingParticipants ? TEXTS.common.loading : TEXTS.agenda.participantSearchButton}
          </Button>
        </div>
        {participantResults.length > 0 && (
          <div className="max-h-40 overflow-y-auto rounded-[10px] border border-[#DDE3EE]">
            {participantResults.map((participant) => (
              <div
                key={participant.id}
                className="flex min-h-[48px] items-center justify-between gap-2 border-b border-[#E8ECF3] px-3 last:border-b-0"
              >
                <span className="min-w-0 text-[13px] text-[#0B1536]">
                  {participant.full_name}
                  <span className="block text-[12px] text-[#566079]">
                    {translateRoleName(participant.role_name)}
                  </span>
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[36px]"
                  aria-label={`${TEXTS.agenda.addParticipantButton}: ${participant.full_name}`}
                  onClick={() => onSelectParticipant(participant)}
                >
                  {TEXTS.agenda.addParticipantButton}
                </Button>
              </div>
            ))}
          </div>
        )}
        {hasSearchedParticipants && participantResults.length === 0 && (
          <p className="text-[12px] text-[#566079] m-0" role="status">
            {TEXTS.agenda.noParticipantsFound}
          </p>
        )}
        {selectedParticipants.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-[12px] font-medium text-[#566079] m-0">
              {TEXTS.agenda.selectedParticipantsLabel}
            </p>
            <ul className="m-0 flex max-h-40 list-none flex-col gap-1 overflow-y-auto p-0">
              {selectedParticipants.map((participant) => (
                <li
                  key={participant.id}
                  className="flex min-h-[44px] items-center justify-between gap-2 rounded-[10px] border border-[#DDE3EE] px-3"
                >
                  <span className="min-w-0 truncate text-[13px] text-[#0B1536]">
                    {participant.full_name}
                  </span>
                  <button
                    type="button"
                    className="min-h-[36px] px-2 text-[12px] font-medium text-[#1565E0]"
                    onClick={() => onRemoveParticipant(participant.id)}
                  >
                    {TEXTS.agenda.removeButton}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <fieldset
          className="flex flex-col gap-2 rounded-[10px] border border-[#DDE3EE] p-3"
          aria-describedby={participantError ? "event-participants-error" : undefined}
        >
          <legend className="px-1 text-[12px] font-medium text-[#566079]">
            {TEXTS.agenda.participantGroupsLabel}
          </legend>
          {loadingParticipantGroups ? (
            <p className="text-[12px] text-[#566079] m-0">{TEXTS.common.loading}</p>
          ) : participantGroups.length === 0 ? (
            <p className="text-[12px] text-[#566079] m-0">
              {TEXTS.agenda.participantGroupsEmpty}
            </p>
          ) : (
            participantGroups.map((group) => (
              <label
                key={group.role_id}
                className="flex min-h-[44px] items-center gap-2 text-[13px] text-[#0B1536]"
              >
                <input
                  type="checkbox"
                  checked={selectedRoleIds.includes(group.role_id)}
                  onChange={() => onToggleRole(group.role_id)}
                  className="h-[18px] w-[18px] accent-[#1565E0]"
                />
                <span className="min-w-0 flex-1">{translateRoleName(group.name)}</span>
                <span className="text-[12px] text-[#566079]">
                  {group.count}{" "}
                  {group.count === 1
                    ? TEXTS.agenda.participantCountSingular
                    : TEXTS.agenda.participantCountPlural}
                </span>
              </label>
            ))
          )}
        </fieldset>
        {participantError && (
          <p
            id="event-participants-error"
            role="alert"
            className="m-0 rounded-[10px] border border-[#F3C2C2] bg-[#FDEFEF] px-3 py-2 text-[12px] text-[#A11D1D]"
          >
            {participantError}
          </p>
        )}
      </section>
      <p className="text-[12.5px] leading-[1.4] text-[#566079] m-0">
        {TEXTS.agenda.autoReminderNote}
      </p>
      <Button
        variant="primary"
        type="submit"
        fullWidth
        className="h-[46px] text-[14.5px] mt-1"
        disabled={creating}
      >
        {creating ? TEXTS.common.loading : TEXTS.agenda.createButton}
      </Button>
    </form>
  );
}

export default function AgendaPage() {
  return (
    <Suspense fallback={<div className="flex items-center justify-center h-full text-[#566079] text-sm">{TEXTS.common.loading}</div>}>
      <AgendaContent />
    </Suspense>
  );
}
