import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { ServiceWorkerRegistration } from "./sw-registration";
import "./globals.css";

// Bundled, so nothing is fetched from elsewhere. The second file holds the rupee sign; without a
// generated fallback in between, the browser reaches it before any system font.
const instrument = localFont({
  src: "./fonts/instrument-sans-latin-wght-normal.woff2",
  weight: "400 700",
  variable: "--font-instrument",
  adjustFontFallback: false,
});
const instrumentExt = localFont({
  src: "./fonts/instrument-sans-latin-ext-wght-normal.woff2",
  weight: "400 700",
  variable: "--font-instrument-ext",
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: "Expenses",
  description: "Private expense tracker",
  applicationName: "Expenses",
  appleWebApp: { capable: true, title: "Expenses", statusBarStyle: "default" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f6f5" },
    { media: "(prefers-color-scheme: dark)", color: "#111113" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className={`${instrument.variable} ${instrumentExt.variable} h-full antialiased`}>
      <body className="min-h-full">
        {children}
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
