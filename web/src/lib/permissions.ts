/**
 * lib/permissions.ts — Source unique des permissions par rôle.
 * Toute logique de rôle dans les composants doit passer par ces fonctions.
 * Aucun test de rôle en dur ailleurs.
 *
 * canManageAgenda se base sur les rôles définis dans lib/mock/roles.ts.
 * L'admin a toujours les droits.
 */

import { User } from "@/lib/mock/users";
import { mockRoles } from "@/lib/mock/roles";

/**
 * Peut gérer l'agenda (créer, modifier, supprimer des événements).
 * Oui : Administrateur + rôles dont agendaManagement === true dans le mock.
 * Non : rôles sans gestion d'agenda, sans rôle.
 */
export function canManageAgenda(user: User | null | undefined): boolean {
  if (!user) return false;
  if (user.canManageAgenda !== undefined) return user.canManageAgenda;
  if (user.isAdmin) return true;
  const role = mockRoles.find((r) => r.name === user.role);
  return role?.agendaManagement ?? false;
}

/**
 * Peut accéder à la section Administration.
 * Oui : Administrateur uniquement (isAdmin ou role === "Administrateur").
 * Non : tous les autres rôles, y compris Équipe technique.
 */
export function canAccessAdmin(user: User | null | undefined): boolean {
  if (!user) return false;
  return Boolean(
    user.isAdmin ||
      user.role?.toLowerCase() === "administrateur" ||
      user.role?.toLowerCase() === "admin"
  );
}

/**
 * Utilisateur de base (lecture seule) : sans rôle spécifique ou rôle Stagiaire.
 * N'a pas accès à l'agenda ni à l'administration.
 */
export function isBaseLevel(user: User | null | undefined): boolean {
  if (!user) return false;
  if (canAccessAdmin(user) || canManageAgenda(user)) return false;
  return true;
}
