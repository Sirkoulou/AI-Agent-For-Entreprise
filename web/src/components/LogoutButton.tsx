"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { Button, type ButtonProps } from "@/components/ui";
import { useSession } from "@/lib/session";

type LogoutButtonProps = Omit<ButtonProps, "onClick" | "type">;

export function LogoutButton(props: LogoutButtonProps) {
  const router = useRouter();
  const { logout } = useSession();

  const handleLogout = async () => {
    await logout();
    router.replace("/connexion");
  };

  return <Button {...props} type="button" onClick={handleLogout} />;
}

export default LogoutButton;
