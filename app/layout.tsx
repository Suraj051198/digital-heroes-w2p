import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Digital Heroes · Custom print, made online",
  description: "Configure, design, proof and order labels, race numbers, MTB boards, stamps, trophies and laser-cut work.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ff5a1f" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-dvh bg-paper text-ink antialiased">{children}</body>
    </html>
  );
}
