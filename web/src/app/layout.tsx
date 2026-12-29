import type { Metadata } from "next";
import "../styles/theme.css";
import "../styles/assistant-content.css";
import "../styles/agenda.css";
import "./globals.css";
import { SessionProvider } from "@/lib/session";
import { LocaleProvider } from "@/lib/locale";

export const metadata: Metadata = {
  title: "AI-Entreprise",
  description: "Assistant interne d'AI-Entreprise",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fr" className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans">
        <LocaleProvider>
          <SessionProvider>{children}</SessionProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
