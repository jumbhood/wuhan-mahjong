import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "Wuhan Mahjong",
  description: "Wuhan Mahjong lobby and room frontend built with Next.js",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="text-slate-100">{children}</body>
    </html>
  );
}
