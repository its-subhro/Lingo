import type { Metadata } from "next";
import "./globals.css";

// small change

export const metadata: Metadata = {
  title: "Lingo",
  description: "Live speech-translation video calls",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
