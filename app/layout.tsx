import type { Metadata } from "next";
import "./globals.css";
import "./studio.css";
import "./engine.css";
import "./puzzles.css";
import "./insights.css";
import "./mentor.css";
import "./coaching.css";
import "./twin-board.css";
import "./twin.css";
import "./guest.css";

import "./refresh.css";
import "./learn-flow.css";
import "./tutor.css";

export const metadata: Metadata = {
  title: "Next Move · Chess Training Journal",
  description: "Review your games, spot recurring mistakes, and make a focused plan for your next session.",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
