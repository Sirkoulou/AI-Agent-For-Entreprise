import React, { Suspense } from "react";
import AppShell from "@/components/AppShell";

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen w-full bg-white font-sans text-[#0B1536] overflow-hidden">
          {children}
        </div>
      }
    >
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
