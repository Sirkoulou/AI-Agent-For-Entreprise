/**
 * lib/format.ts — Utilitaires de formatage partagés pour l'application AI-Entreprise.
 * Format standard événement : « Lundi 23 novembre, 09:00 » (locale fr).
 */

export function formatEventDate(dateInput: string | Date | undefined | null): string {
  if (!dateInput) return "";

  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) {
    // Si la valeur n'est pas parsable en Date ISO (ex. déjà formatée), on la retourne telle quelle
    return String(dateInput);
  }

  const weekday = d.toLocaleDateString("fr-FR", { weekday: "long" });
  const day = d.toLocaleDateString("fr-FR", { day: "numeric" });
  const month = d.toLocaleDateString("fr-FR", { month: "long" });
  const time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

  const capitalizedWeekday = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  return `${capitalizedWeekday} ${day} ${month}, ${time}`;
}

/** Convert an instant to the browser's local value for a datetime-local input. */
export function toLocalDateTimeInput(dateInput: string | Date | undefined | null): string {
  if (!dateInput) return "";

  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) return "";

  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 16);
}

export default formatEventDate;
