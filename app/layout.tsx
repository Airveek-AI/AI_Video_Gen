import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "./globals.css";

export const metadata: Metadata = {
  title: "Airveek | Video Editing Interface",
  description: "Airveek is a responsive video editing interface with a prompt composer and a gallery of video styles.",
};

export const viewport: Viewport = { viewportFit: "cover", interactiveWidget: "resizes-content" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
