import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@enzi/ui/globals.css";

export const metadata: Metadata = {
  title: "Enzi ERP",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
