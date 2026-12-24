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
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "UniLoop",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eaf3ff" },
    { media: "(prefers-color-scheme: dark)", color: "#070c1c" },
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

const HER_INIT_SCRIPT = `(function(){try{if(localStorage.getItem('uniloop-her-theme')==='her'){document.documentElement.setAttribute('data-theme','her');}}catch(e){}})();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning className={`${jakarta.variable} h-full antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: HER_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full font-sans text-[var(--ink)] selection:bg-[var(--accent-soft)] selection:text-[var(--accent-text)]">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
