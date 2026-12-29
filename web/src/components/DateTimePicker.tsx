"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";

type DateTimePickerProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  error?: string;
};

const WEEKDAYS_FR = ["L", "M", "M", "J", "V", "S", "D"];
const WEEKDAYS_EN = ["M", "T", "W", "T", "F", "S", "S"];

function parseLocalValue(value: string): Date | null {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) return null;

  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function toLocalValue(date: Date, hours: number, minutes: number): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(hours)}:${pad(minutes)}`;
}

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function capitalise(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export default function DateTimePicker({
  label,
  value,
  onChange,
  placeholder,
  error,
}: DateTimePickerProps) {
  const { locale } = useLocale();
  const pickerId = useId();
  const pickerRef = useRef<HTMLDivElement>(null);
  const selected = parseLocalValue(value);
  const [isOpen, setIsOpen] = useState(false);
  const [calendarDate, setCalendarDate] = useState<Date>(selected ?? new Date());
  const [hourDraft, setHourDraft] = useState(selected ? pad(selected.getHours()) : "09");
  const [minuteDraft, setMinuteDraft] = useState(selected ? pad(selected.getMinutes()) : "00");

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const hours = selected?.getHours() ?? 9;
  const minutes = selected?.getMinutes() ?? 0;
  const monthLabel = capitalise(
    new Intl.DateTimeFormat(locale === "en" ? "en-US" : "fr-FR", {
      month: "long",
      year: "numeric",
    }).format(calendarDate),
  );
  const weekdays = locale === "en" ? WEEKDAYS_EN : WEEKDAYS_FR;
  const firstDayOffset = (new Date(calendarDate.getFullYear(), calendarDate.getMonth(), 1).getDay() + 6) % 7;
  const daysInMonth = new Date(calendarDate.getFullYear(), calendarDate.getMonth() + 1, 0).getDate();
  const todayKey = dateKey(new Date());
  const selectedKey = selected ? dateKey(selected) : "";
  const inputErrorId = `${pickerId}-error`;

  const updateDateTime = (nextDate: Date, nextHours = hours, nextMinutes = minutes) => {
    onChange(toLocalValue(nextDate, nextHours, nextMinutes));
  };

  const togglePicker = () => {
    if (!isOpen) {
      setCalendarDate(selected ?? new Date());
      setHourDraft(selected ? pad(selected.getHours()) : "09");
      setMinuteDraft(selected ? pad(selected.getMinutes()) : "00");
    }
    setIsOpen((open) => !open);
  };

  const updateTimeDraft = (part: "hour" | "minute", rawValue: string) => {
    const digits = rawValue.replace(/\D/g, "").slice(0, 2);
    if (part === "hour") setHourDraft(digits);
    else setMinuteDraft(digits);
    if (!digits) return;

    const numericValue = Number(digits);
    const maximum = part === "hour" ? 23 : 59;
    if (numericValue > maximum) return;

    const nextHours = part === "hour" ? numericValue : hours;
    const nextMinutes = part === "minute" ? numericValue : minutes;
    updateDateTime(selected ?? calendarDate, nextHours, nextMinutes);
  };

  const commitTimeDraft = (part: "hour" | "minute") => {
    const draft = part === "hour" ? hourDraft : minuteDraft;
    const maximum = part === "hour" ? 23 : 59;
    const numericValue = Number(draft);
    if (!draft || Number.isNaN(numericValue) || numericValue > maximum) {
      if (part === "hour") setHourDraft(pad(hours));
      else setMinuteDraft(pad(minutes));
      return;
    }
    if (part === "hour") setHourDraft(pad(numericValue));
    else setMinuteDraft(pad(numericValue));
  };

  const handleDaySelect = (day: number) => {
    const nextDate = new Date(calendarDate.getFullYear(), calendarDate.getMonth(), day);
    updateDateTime(nextDate);
  };

  const handleToday = () => {
    const today = new Date();
    setCalendarDate(today);
    updateDateTime(today);
  };

  const changeMonth = (offset: number) => {
    setCalendarDate(
      new Date(calendarDate.getFullYear(), calendarDate.getMonth() + offset, 1),
    );
  };

  const displayValue = selected
    ? `${capitalise(
        new Intl.DateTimeFormat("fr-FR", {
          weekday: "short",
          day: "numeric",
          month: "long",
        }).format(selected),
      )} · ${pad(hours)}:${pad(minutes)}`
    : "";

  return (
    <div className="agenda-date-picker" ref={pickerRef}>
      <span className="agenda-date-picker-label">{label}</span>
      <button
        type="button"
        className={`agenda-date-picker-trigger${isOpen ? " is-open" : ""}${error ? " has-error" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-describedby={error ? inputErrorId : undefined}
        onClick={togglePicker}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
          <path d="M7.5 3.5v4M16.5 3.5v4M3.5 10h17" />
        </svg>
        <span className={displayValue ? "" : "is-placeholder"}>
          {displayValue || placeholder}
        </span>
        <svg className="agenda-date-picker-chevron" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {error && (
        <span id={inputErrorId} className="agenda-date-picker-error" role="alert">
          {error}
        </span>
      )}

      {isOpen && (
        <div
          className="agenda-date-picker-popover"
          role="dialog"
          aria-label={TEXTS.agenda.datePickerSelectionLabel}
        >
          <div className="agenda-date-picker-calendar">
            <div className="agenda-date-picker-month-header">
              <strong>{monthLabel}</strong>
              <span className="agenda-date-picker-month-actions">
                <button
                  type="button"
                  aria-label={TEXTS.agenda.datePickerPreviousMonth}
                  onClick={() => changeMonth(-1)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
                </button>
                <button
                  type="button"
                  aria-label={TEXTS.agenda.datePickerNextMonth}
                  onClick={() => changeMonth(1)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
                </button>
              </span>
            </div>
            <div className="agenda-date-picker-weekdays" aria-hidden="true">
              {weekdays.map((weekday, index) => <span key={`${weekday}-${index}`}>{weekday}</span>)}
            </div>
            <div className="agenda-date-picker-days">
              {Array.from({ length: firstDayOffset + daysInMonth }, (_, index) => {
                if (index < firstDayOffset) return <span key={`empty-${index}`} aria-hidden="true" />;
                const day = index - firstDayOffset + 1;
                const date = new Date(calendarDate.getFullYear(), calendarDate.getMonth(), day);
                const key = dateKey(date);
                return (
                  <button
                    key={key}
                    type="button"
                    className={`${key === selectedKey ? "is-selected " : ""}${key === todayKey ? "is-today" : ""}`}
                    aria-label={new Intl.DateTimeFormat("fr-FR", {
                      dateStyle: "full",
                    }).format(date)}
                    aria-pressed={key === selectedKey}
                    onClick={() => handleDaySelect(day)}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
            <button type="button" className="agenda-date-picker-today" onClick={handleToday}>
              {TEXTS.agenda.datePickerToday}
            </button>
          </div>

          <div className="agenda-date-picker-time">
            <span className="agenda-date-picker-time-label">{TEXTS.agenda.datePickerHour}</span>
            <div className="agenda-date-picker-time-summary">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="8.5" />
                <path d="M12 7v5l3.5 2" />
              </svg>
              <strong>{pad(hours)}:{pad(minutes)}</strong>
            </div>
            <div className="agenda-date-picker-time-fields">
              <label>
                <span>{TEXTS.agenda.datePickerHours}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={2}
                  aria-label={TEXTS.agenda.datePickerHours}
                  value={hourDraft}
                  onChange={(event) => updateTimeDraft("hour", event.target.value)}
                  onBlur={() => commitTimeDraft("hour")}
                />
              </label>
              <span className="agenda-date-picker-time-separator">:</span>
              <label>
                <span>{TEXTS.agenda.datePickerMinutes}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={2}
                  aria-label={TEXTS.agenda.datePickerMinutes}
                  value={minuteDraft}
                  onChange={(event) => updateTimeDraft("minute", event.target.value)}
                  onBlur={() => commitTimeDraft("minute")}
                />
              </label>
            </div>
            <p>{TEXTS.agenda.datePickerHelp}</p>
            <button type="button" className="agenda-date-picker-done" onClick={() => setIsOpen(false)}>
              {TEXTS.agenda.datePickerDone}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
