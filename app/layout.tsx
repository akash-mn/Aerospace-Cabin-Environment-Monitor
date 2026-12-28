import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import "./aero.css";

export const metadata: Metadata = {
  title: "AeroSense | Cabin ECS Monitor",
  description: "Live cabin temperature, humidity and dew point monitoring for aerospace environments.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#8a9aaa",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="stylesheet" href="https://db.onlinewebfonts.com/c/e66905e07608167a84e6ad52f638c3c6?family=Helvetica+Now+Var" />
      </head>
      <body>{children}</body>
    </html>
  );
}
