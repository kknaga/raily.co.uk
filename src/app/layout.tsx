import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { IBM_Plex_Mono, IBM_Plex_Sans, Source_Serif_4 } from "next/font/google";
import { GoogleTagManager } from "@next/third-parties/google";
import { PwaRegister } from "@/components/PwaRegister";
import { NavigationProgress } from "@/components/NavigationProgress";
import { FeedbackWidget } from "@/components/FeedbackWidget";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { getAdSenseClient } from "@/lib/adsense";
import { SITE_URL } from "@/lib/seo";
import "./globals.css";

const sourceSerif = Source_Serif_4({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-source-serif",
  display: "swap",
});

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-ibm-plex-sans",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F6F4EE" },
    { media: "(prefers-color-scheme: dark)", color: "#111418" },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: "raily.co.uk",
  title: {
    default: "raily.co.uk | Live UK Train & Carriage Crowding",
    template: "%s | raily.co.uk",
  },
  description:
    "Live UK train and per-carriage crowding, historical busyness by time, day, and month, station crowding, and live departures.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/logo.svg?v=2", type: "image/svg+xml" },
      { url: "/favicon.ico?v=2", sizes: "16x16 32x32 48x48" },
      { url: "/icons/icon-192x192.png?v=2", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512x512.png?v=2", sizes: "512x512", type: "image/png" },
    ],
    shortcut: ["/favicon.ico?v=2"],
    apple: [
      { url: "/apple-touch-icon.png?v=2", sizes: "180x180", type: "image/png" },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "raily",
  },
  openGraph: {
    type: "website",
    siteName: "raily.co.uk",
    locale: "en_GB",
    title: "raily.co.uk | Live UK Train & Carriage Crowding",
    description:
      "Live per-carriage crowding, historical patterns, and station busyness for UK rail commuters.",
    url: "/",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "raily.co.uk | Live UK Train & Carriage Crowding",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "raily.co.uk | Live UK Train & Carriage Crowding",
    description:
      "Live per-carriage crowding, historical patterns, and station busyness for UK rail commuters.",
    images: ["/og-image.png"],
  },
};

const FOUC_SCRIPT = `try{var s=localStorage.getItem("color-scheme");if(s==="light"||s==="dark"){document.querySelector('meta[name="color-scheme"]').content=s;}}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const gtmId = process.env.NEXT_PUBLIC_GTM_ID?.trim() || "GTM-KX4RW85L";
  const adsenseClient = getAdSenseClient();

  return (
    <html
      lang="en-GB"
      suppressHydrationWarning
      className={`${sourceSerif.variable} ${ibmPlexSans.variable} ${ibmPlexMono.variable}`}
    >
      <head>
        <meta name="color-scheme" content="light dark" suppressHydrationWarning />
        {gtmId ? (
          <link rel="preconnect" href="https://www.googletagmanager.com" />
        ) : null}
        <script dangerouslySetInnerHTML={{ __html: FOUC_SCRIPT }} />
        {adsenseClient ? (
          <meta name="google-adsense-account" content={adsenseClient} />
        ) : null}
      </head>
      {gtmId ? <GoogleTagManager gtmId={gtmId} /> : null}
      <body
        className="flex min-h-screen flex-col"
        suppressHydrationWarning
      >
        {adsenseClient ? (
          <Script
            id="raily-adsense"
            src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${adsenseClient}`}
            crossOrigin="anonymous"
            strategy="afterInteractive"
          />
        ) : null}
        <NavigationProgress />
        <PwaRegister />
        <SiteHeader />
        <main className="flex-1">{children}</main>
        <SiteFooter />
        <FeedbackWidget site="raily" />
      </body>
    </html>
  );
}
