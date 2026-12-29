import React from "react";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen w-full box-border bg-[#F4F6FB] font-sans text-[#0B1536] flex items-center justify-center p-[20px] md:p-[36px]">
      {children}
    </div>
  );
}
