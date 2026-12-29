"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  Suspense,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import type { User } from "@/lib/mock/users";
import { canAccessAdmin } from "@/lib/permissions";
import { TEXTS } from "@/lib/texts";
import { Modal } from "@/components/ui";
import {
  AccountResponse,
  ApiError,
  getCurrentAccount,
  getRecoveryCodes,
  loginAccount,
  logoutAccount,
} from "@/services/api";

interface SessionContextType {
  user: User | null;
  isLoading: boolean;
  sessionError: string | null;
  isAuthenticated: boolean;
  isAdmin: boolean;
  recoveryCodesPending: boolean;
  login: (email: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  setUser: (user: User | null) => void;
  setRecoveryCodesPending: (pending: boolean) => void;
}

export class SessionLoginError extends Error {
  constructor(
    readonly state: string,
    readonly details?: {
      createdAt?: string | null;
      deletedAt?: string | null;
      purgeAt?: string | null;
    },
  ) {
    super(state);
    this.name = "SessionLoginError";
  }
}

function mapAccount(account: AccountResponse): User {
  const initials = account.full_name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();

  return {
    id: String(account.user_id),
    name: account.full_name,
    email: account.email,
    role: account.role_name ?? "",
    isAdmin: account.is_admin,
    canManageAgenda: account.can_manage_calendar,
    status: account.deleted_at ? "deleted" : account.deactivated_at ? "disabled" : "active",
    statusText: account.deactivated_at ? "Désactivé" : "Actif",
    statusType: account.deactivated_at ? "warning" : "active",
    initials,
    expiresAt: account.valid_until ?? undefined,
    deactivatedAt: account.deactivated_at ?? undefined,
    deletedAt: account.deleted_at ?? undefined,
    purgeAt: account.purge_at ?? undefined,
    hasReactivationRequest: account.has_reactivation_request,
  };
}

const SessionContext = createContext<SessionContextType | undefined>(undefined);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [recoveryCodesPending, setRecoveryCodesPendingState] = useState(false);
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);
  const logoutResolverRef = useRef<((confirmed: boolean) => void) | null>(null);
  const router = useRouter();

  const setUser = useCallback((newUser: User | null) => {
    setUserState(newUser);
    setSessionError(null);
  }, []);

  const setRecoveryCodesPending = useCallback((pending: boolean) => {
    setRecoveryCodesPendingState(pending);
  }, []);

  const requestLogoutConfirmation = useCallback(() => {
    return new Promise<boolean>((resolve) => {
      logoutResolverRef.current = resolve;
      setLogoutDialogOpen(true);
    });
  }, []);

  const resolveLogoutConfirmation = useCallback((confirmed: boolean) => {
    setLogoutDialogOpen(false);
    const resolve = logoutResolverRef.current;
    logoutResolverRef.current = null;
    resolve?.(confirmed);
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function initSession() {
      try {
        const account = await getCurrentAccount();
        let pendingCodes: string[] = [];
        if (account.recovery_codes_acknowledged_at === null) {
          try {
            pendingCodes = (await getRecoveryCodes()).recovery_codes;
          } catch (error) {
            console.error("Impossible de récupérer les codes non confirmés.", error);
          }
        }
        if (isMounted) {
          setUserState(mapAccount(account));
          if (pendingCodes.length) {
            window.sessionStorage.setItem("ai-entreprise:recovery-codes", JSON.stringify(pendingCodes));
            setRecoveryCodesPendingState(true);
          }
        }
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          if (isMounted) setUserState(null);
        } else {
          const message =
            error instanceof Error ? error.message : "La session n'a pas pu être vérifiée.";
          console.error("Impossible de vérifier la session auprès de l'API.", error);
          if (isMounted) {
            setUserState(null);
            setSessionError(message);
          }
        }
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    initSession();

    return () => {
      isMounted = false;
    };
  }, []);

  const handleLogin = useCallback(
    async (email: string, password: string): Promise<User> => {
      setIsLoading(true);
      setSessionError(null);
      try {
        const response = await loginAccount(email, password);
        if (response.state === "deactivated") {
          const account = await getCurrentAccount();
          const disabledUser = mapAccount(account);
          setUser(disabledUser);
          const recoveryCodes = response.recovery_codes?.length
            ? response.recovery_codes
            : (await getRecoveryCodes()).recovery_codes;
          if (recoveryCodes.length) {
            window.sessionStorage.setItem(
              "ai-entreprise:recovery-codes",
              JSON.stringify(recoveryCodes),
            );
            setRecoveryCodesPendingState(true);
            router.replace("/codes-recuperation");
          }
          return disabledUser;
        }
        if (response.state !== "ok") {
          throw new SessionLoginError(response.state, {
            createdAt: response.created_at,
            deletedAt: response.deleted_at,
            purgeAt: response.purge_at,
          });
        }
        const account = await getCurrentAccount();
        const loggedUser = mapAccount(account);
        setUser(loggedUser);
        const recoveryCodes = response.recovery_codes?.length
          ? response.recovery_codes
          : (await getRecoveryCodes()).recovery_codes;
        if (recoveryCodes.length) {
          window.sessionStorage.setItem(
            "ai-entreprise:recovery-codes",
            JSON.stringify(recoveryCodes),
          );
          setRecoveryCodesPendingState(true);
          router.replace("/codes-recuperation");
        }
        return loggedUser;
      } finally {
        setIsLoading(false);
      }
    },
    [router, setUser]
  );

  const handleLogout = useCallback(async (): Promise<void> => {
    if (!(await requestLogoutConfirmation())) return;
    setUserState(null);
      setRecoveryCodesPendingState(false);
    try {
      await logoutAccount();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "La déconnexion auprès du serveur a échoué.";
      setSessionError(message);
      console.error("La requête de déconnexion a échoué.", error);
    } finally {
      setIsLoading(false);
      router.replace("/connexion");
    }
  }, [requestLogoutConfirmation, router]);

  const isAdmin = useMemo(() => {
    return canAccessAdmin(user);
  }, [user]);

  const value = useMemo(
    () => ({
      user,
      isLoading,
      sessionError,
      isAuthenticated: Boolean(user),
      isAdmin,
      recoveryCodesPending,
      login: handleLogin,
      logout: handleLogout,
      setUser,
      setRecoveryCodesPending,
    }),
    [
      user,
      isLoading,
      sessionError,
      isAdmin,
      recoveryCodesPending,
      handleLogin,
      handleLogout,
      setUser,
      setRecoveryCodesPending,
    ]
  );

  return (
    <SessionContext.Provider value={value}>
      <Suspense fallback={null}>
        <SessionRouteGuard />
      </Suspense>
      {children}
      <Modal
        isOpen={logoutDialogOpen}
        onClose={() => resolveLogoutConfirmation(false)}
        title={TEXTS.auth.logoutConfirmationTitle}
        description={TEXTS.auth.logoutConfirmationDescription}
        confirmLabel={TEXTS.auth.logoutButton}
        onConfirm={() => resolveLogoutConfirmation(true)}
      />
    </SessionContext.Provider>
  );
}

function SessionRouteGuard() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isLoading, recoveryCodesPending } = useSession();

  useEffect(() => {
    if (isLoading) return;

    // 1. Sans session -> seuls les écrans auth publics sont accessibles sans authentification
    const publicAuthRoutes =
      pathname === "/connexion" ||
      pathname === "/mot-de-passe-oublie" ||
      pathname === "/compte-supprime" ||
      pathname === "/compte-en-attente" ||
      pathname === "/demande-refusee";
    if (!user) {
      if (!publicAuthRoutes) {
        router.replace("/connexion?expired=1");
      }
      return;
    }

    if (recoveryCodesPending && pathname !== "/codes-recuperation") {
      router.replace("/codes-recuperation");
      return;
    }

    if (pathname === "/codes-recuperation") {
      return;
    }

    // 2. Compte au statut désactivé / en attente / refusé / supprimé -> l'écran d'état correspondant
    const status = user.status;
    if (status === "disabled") {
      if (user.hasReactivationRequest || user.statusText?.includes("demande")) {
        if (pathname !== "/demande-envoyee") {
          router.replace("/demande-envoyee");
        }
        return;
      }
      if (pathname !== "/desactive") {
        router.replace("/desactive");
      }
      return;
    }

    if (status === "pending") {
      if (pathname !== "/compte-en-attente") {
        router.replace("/compte-en-attente");
      }
      return;
    }

    if (status === "deleted") {
      if (pathname !== "/compte-supprime") {
        const params = new URLSearchParams();
        if (user.deletedAt) params.set("deleted_at", user.deletedAt);
        if (user.purgeAt) params.set("purge_at", user.purgeAt);
        const query = params.toString();
        router.replace(query ? `/compte-supprime?${query}` : "/compte-supprime");
      }
      return;
    }

    if (status === "rejected") {
      if (pathname !== "/demande-refusee") {
        router.replace("/demande-refusee");
      }
      return;
    }

    // Si le compte est actif et valide mais se trouve sur un écran auth, redirection vers le chat
    const isAuthRoute =
      pathname === "/connexion" ||
      pathname === "/mot-de-passe-oublie" ||
      pathname === "/desactive" ||
      pathname === "/demande-envoyee" ||
      pathname === "/delai-depasse" ||
      pathname === "/compte-supprime" ||
      pathname === "/compte-en-attente" ||
      pathname === "/demande-refusee";
    if (isAuthRoute) {
      router.replace("/chat");
      return;
    }

    // 3. Utilisateur non admin sur /admin -> redirection vers l'accueil (chat)
    if (pathname.startsWith("/admin") && !canAccessAdmin(user)) {
      router.replace("/chat");
      return;
    }
  }, [user, isLoading, pathname, recoveryCodesPending, router]);

  return null;
}

export function useSession(): SessionContextType {
  const context = useContext(SessionContext);
  if (!context) {
    throw new Error("useSession must be used within a SessionProvider");
  }
  return context;
}

export default useSession;
