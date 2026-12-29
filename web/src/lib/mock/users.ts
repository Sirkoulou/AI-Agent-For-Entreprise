import { TEXTS } from "@/lib/texts";

export const EMAIL_DOMAIN = "@ai-entreprise.com";

export interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  isAdmin?: boolean;
  canManageAgenda?: boolean;
  status: "active" | "disabled" | "pending" | "rejected" | "deleted";
  statusText: string;
  statusType: "active" | "warning" | "danger";
  initials: string;
  expiresAt?: string;
  deactivatedAt?: string;
  deletedAt?: string;
  purgeAt?: string;
  hasReactivationRequest?: boolean;
  reactivationMessage?: string;
  reactivationDate?: string;
}

export interface RegistrationRequest {
  id: string;
  name: string;
  email: string;
  requestDate: string;
}

export interface ReactivationRequestItem {
  id: string;
  userId: string;
  name: string;
  email: string;
  disabledDate: string;
  message: string;
  status: "Demande reçue" | "Pas de demande, 12 h restantes" | "Délai dépassé";
  statusColor: string;
}

export interface ValiditySettings {
  duration: number;
  unit: "jours" | "mois" | "années";
  autoDeactivate: boolean;
}

// Données de base internes
const usersData: User[] = [
  {
    // Admin AI-Entreprise : administrateur pur (isAdmin + role Administrateur)
    id: "u-0",
    name: "Admin AI-Entreprise",
    email: `admin${EMAIL_DOMAIN}`,
    role: "Administrateur",
    isAdmin: true,
    status: "active",
    statusText: "Actif",
    statusType: "active",
    initials: "AN",
  },
  {
    // Awa Mbarga : Équipe technique (agenda oui, admin non)
    id: "u-1",
    name: "Awa Mbarga",
    email: `a.mbarga${EMAIL_DOMAIN}`,
    role: "Équipe technique",
    isAdmin: false,
    status: "active",
    statusText: "Actif",
    statusType: "active",
    initials: "AM",
  },
  {
    // Karim Bello : sans rôle (lecture seule)
    id: "u-2",
    name: "Karim Bello",
    email: `k.bello${EMAIL_DOMAIN}`,
    role: "",
    isAdmin: false,
    status: "active",
    statusText: "Actif, expire le 15/02/2027",
    statusType: "active",
    initials: "KB",
    expiresAt: "15/02/2027",
  },
  {
    id: "u-3",
    name: "Lea Mvondo",
    email: `l.mvondo${EMAIL_DOMAIN}`,
    role: "Stagiaire",
    isAdmin: false,
    status: "disabled",
    statusText: "Désactivé, réactivation possible pendant 31 h",
    statusType: "warning",
    initials: "LM",
  },
  {
    id: "u-4",
    name: "Fatou Ndiaye",
    email: `f.ndiaye${EMAIL_DOMAIN}`,
    role: "Stagiaire",
    isAdmin: false,
    status: "pending",
    statusText: "En attente de validation",
    statusType: "warning",
    initials: "FN",
  },
  {
    id: "u-5",
    name: "Samuel Eto",
    email: `s.eto${EMAIL_DOMAIN}`,
    role: "Stagiaire",
    isAdmin: false,
    status: "deleted",
    statusText: "Suppression le 20/12/2026",
    statusType: "danger",
    initials: "SE",
  },
];

let registrationRequestsData: RegistrationRequest[] = [
  {
    id: "req-1",
    name: "Fatou Ndiaye",
    email: `f.ndiaye${EMAIL_DOMAIN}`,
    requestDate: "Demande du 20/11/2026",
  },
  {
    id: "req-2",
    name: "Karim Bello",
    email: `k.bello${EMAIL_DOMAIN}`,
    requestDate: "Demande du 19/11/2026",
  },
  {
    id: "req-3",
    name: "Lea Mvondo",
    email: `l.mvondo${EMAIL_DOMAIN}`,
    requestDate: "Demande du 18/11/2026",
  },
];

let reactivationsData: ReactivationRequestItem[] = [
  {
    id: "react-1",
    userId: "u-3",
    name: "Lea Mvondo",
    email: `l.mvondo${EMAIL_DOMAIN}`,
    disabledDate: "20/11/2026",
    message: "Stage prolongé jusqu'en mars",
    status: "Demande reçue",
    statusColor: "#1565E0",
  },
  {
    id: "react-2",
    userId: "u-5",
    name: "Samuel Eto",
    email: `s.eto${EMAIL_DOMAIN}`,
    disabledDate: "21/11/2026",
    message: "Aucun",
    status: "Pas de demande, 12 h restantes",
    statusColor: "#8C94A8",
  },
  {
    id: "react-3",
    userId: "u-4",
    name: "Fatou Ndiaye",
    email: `f.ndiaye${EMAIL_DOMAIN}`,
    disabledDate: "17/11/2026",
    message: "Aucun",
    status: "Délai dépassé",
    statusColor: "#C0392B",
  },
];

let validitySettingsData: ValiditySettings = {
  duration: 3,
  unit: "mois",
  autoDeactivate: true,
};

const userPasswords = new Map<string, string>();
usersData.forEach(({ id }) => userPasswords.set(id, "password123"));

// Fonctions asynchrones conformes aux exigences
export async function getUsers(): Promise<User[]> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  return usersData.map((u) => ({ ...u }));
}

export async function getUserById(id: string): Promise<User | undefined> {
  await new Promise((resolve) => setTimeout(resolve, 30));
  const u = usersData.find((user) => user.id === id);
  return u ? { ...u } : undefined;
}

export async function getUserByEmail(email: string): Promise<User | undefined> {
  await new Promise((resolve) => setTimeout(resolve, 30));
  const normalized = email.trim().toLowerCase();
  const u = usersData.find(
    (user) =>
      user.email.toLowerCase() === normalized ||
      user.email.toLowerCase() === normalized.replace("@[domaine]", EMAIL_DOMAIN)
  );
  return u ? { ...u } : undefined;
}

export async function getCurrentUser(): Promise<User | null> {
  await new Promise((resolve) => setTimeout(resolve, 30));
  // Utilisateur actif par défaut (Awa Mbarga)
  const awa = usersData.find((u) => u.id === "u-1") || usersData[0];
  return { ...awa };
}

export function getProfileAccessExpiration(user: User | null): string {
  return (
    user?.expiresAt ??
    usersData.find(({ expiresAt }) => expiresAt)?.expiresAt ??
    ""
  );
}

export async function changePassword(
  userId: string,
  oldPassword: string,
  newPassword: string
): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  if (userPasswords.get(userId) !== oldPassword) {
    throw new Error(TEXTS.profile.incorrectOldPassword);
  }
  if (newPassword.length < 8) {
    throw new Error(TEXTS.profile.passwordTooShort);
  }
  userPasswords.set(userId, newPassword);
}

export async function login(email: string, password?: string): Promise<User> {
  await new Promise((resolve) => setTimeout(resolve, 100));
  const user = await getUserByEmail(email);
  if (!user || !password || password !== userPasswords.get(user.id)) {
    throw new Error(TEXTS.toasts.invalidCredentials);
  }
  return { ...user };
}

export async function logout(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

export async function getRegistrationRequests(): Promise<RegistrationRequest[]> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  return registrationRequestsData.map((r) => ({ ...r }));
}

export async function register(data: {
  name: string;
  email: string;
  password?: string;
}): Promise<RegistrationRequest> {
  await new Promise((resolve) => setTimeout(resolve, 100));
  const newReq: RegistrationRequest = {
    id: `req-${Date.now()}`,
    name: data.name,
    email: data.email,
    requestDate: `Demande du ${new Date().toLocaleDateString("fr-FR")}`,
  };
  registrationRequestsData.unshift(newReq);
  return newReq;
}

export async function approveRegistrationRequest(id: string): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 60));
  const req = registrationRequestsData.find((r) => r.id === id);
  if (!req) return;
  const user = usersData.find((u) => u.email === req.email);
  if (user) {
    user.status = "active";
    user.statusText = "Actif";
    user.statusType = "active";
    user.role = "";
  }
  registrationRequestsData = registrationRequestsData.filter((r) => r.id !== id);
}

export async function rejectRegistrationRequest(id: string): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 60));
  const req = registrationRequestsData.find((r) => r.id === id);
  if (!req) return;
  const user = usersData.find((u) => u.email === req.email);
  if (user) {
    user.status = "rejected";
    user.statusText = "Refusé";
    user.statusType = "danger";
  }
  registrationRequestsData = registrationRequestsData.filter((r) => r.id !== id);
}

export async function deleteUser(id: string): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  const user = usersData.find((u) => u.id === id);
  if (user) {
    user.status = "deleted";
    user.statusText = "Suppression le 20/12/2026";
    user.statusType = "danger";
  }
}

export async function reactivateUser(id: string): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  const user = usersData.find((u) => u.id === id);
  if (user) {
    user.status = "active";
    user.statusText = "Actif, expire le 15/02/2027";
    user.statusType = "active";
    user.hasReactivationRequest = false;
  }
}

export async function restoreUser(id: string): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  const user = usersData.find((u) => u.id === id);
  if (user) {
    user.status = "active";
    user.statusText = "Actif";
    user.statusType = "active";
    user.hasReactivationRequest = false;
  }
}

export async function updateUserRole(id: string, role: string): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  const user = usersData.find((u) => u.id === id);
  if (user) {
    user.role = role;
  }
}

export async function getReactivationRequests(): Promise<ReactivationRequestItem[]> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  return reactivationsData.map((r) => ({ ...r }));
}

export async function requestReactivation(
  userId: string,
  message?: string
): Promise<User> {
  await new Promise((resolve) => setTimeout(resolve, 80));
  const user = usersData.find((u) => u.id === userId) || usersData.find((u) => u.status === "disabled");
  if (!user) throw new Error("Utilisateur introuvable.");

  const dateStr = new Date().toLocaleDateString("fr-FR");
  const msgStr = message?.trim() || "Aucun";

  // Statut du compte = désactivé avec demande
  user.hasReactivationRequest = true;
  user.reactivationMessage = msgStr;
  user.reactivationDate = dateStr;
  user.status = "disabled";
  user.statusText = "Désactivé, demande envoyée";
  user.statusType = "warning";

  // Enregistre ou met à jour la demande dans reactivationsData pour admin/reactivations
  const existingReq = reactivationsData.find(
    (r) => r.userId === user.id || r.email.toLowerCase() === user.email.toLowerCase()
  );

  if (existingReq) {
    existingReq.status = "Demande reçue";
    existingReq.statusColor = "#1565E0";
    existingReq.message = msgStr;
    existingReq.disabledDate = existingReq.disabledDate || dateStr;
  } else {
    reactivationsData.unshift({
      id: `react-${Date.now()}`,
      userId: user.id,
      name: user.name,
      email: user.email,
      disabledDate: dateStr,
      message: msgStr,
      status: "Demande reçue",
      statusColor: "#1565E0",
    });
  }

  return { ...user };
}

export async function approveReactivation(id: string): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 60));
  const req = reactivationsData.find((r) => r.id === id);
  if (!req) return;
  const user = usersData.find((u) => u.id === req.userId || u.email === req.email);
  if (user) {
    user.status = "active";
    user.statusText = "Actif, expire le 15/02/2027";
    user.statusType = "active";
    user.hasReactivationRequest = false;
  }
  reactivationsData = reactivationsData.filter((r) => r.id !== id);
}

export async function rejectReactivation(id: string): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 60));
  const req = reactivationsData.find((r) => r.id === id);
  if (!req) return;
  const user = usersData.find((u) => u.id === req.userId || u.email === req.email);
  if (user) {
    user.status = "disabled";
    user.statusText = "Désactivé";
    user.statusType = "warning";
    user.hasReactivationRequest = false;
  }
  reactivationsData = reactivationsData.filter((r) => r.id !== id);
}

export async function getValiditySettings(): Promise<ValiditySettings> {
  await new Promise((resolve) => setTimeout(resolve, 30));
  return { ...validitySettingsData };
}

export async function saveValiditySettings(settings: ValiditySettings): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  validitySettingsData = { ...settings };
}
