import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  title: "UniLoop — Campus Cab Pooling",
  description: "Find college students heading to the airport or railway station at the same time and split the cab fare.",
  manifest: "/manifest.webmanifest",
  openGraph: {
    title: "UniLoop — Campus Cab Pooling",
    description: "Split airport & station cabs with students from your college. Check live seats, fare split & co-rider chat.",
    type: "website",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "UniLoop",
  },
};

export const viewport: Viewport = {
  themeColor: "#faf9f7",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${jakarta.variable} h-full antialiased`}>
      <body className="min-h-full bg-[var(--bg)] font-sans text-[var(--ink)] selection:bg-[var(--accent-soft)] selection:text-[var(--accent)]">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
