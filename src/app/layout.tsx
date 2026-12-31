import type { Metadata, Viewport } from "next";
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
          <>
            <meta name="google-adsense-account" content={adsenseClient} />
            <link
              rel="preconnect"
              href="https://pagead2.googlesyndication.com"
              crossOrigin="anonymous"
            />
            <link rel="dns-prefetch" href="https://pagead2.googlesyndication.com" />
            <script
              id="raily-adsense-loader"
              dangerouslySetInnerHTML={{
                __html: `(function(){var w=window;var d=document;if(w.__railyAdsInit)return;w.__railyAdsInit=true;window.addEventListener('error',function(e){var t=e&&e.target;if(t&&t.tagName==='SCRIPT'&&String(t.src||'').indexOf('adsbygoogle.js')!==-1){d.documentElement.dataset.adsenseBlocked='true';}},true);var isMobile=!!(w.matchMedia&&w.matchMedia('(max-width: 768px)').matches);var evts=['scroll','pointerdown','keydown','touchstart','mousemove'];var timer=null,onLoad=null,onDcl=null;function cleanup(){for(var i=0;i<evts.length;i++)w.removeEventListener(evts[i],schedule);if(onLoad){w.removeEventListener('load',onLoad);onLoad=null;}if(onDcl){d.removeEventListener('DOMContentLoaded',onDcl);onDcl=null;}if(timer!==null){clearTimeout(timer);timer=null;}}function load(){cleanup();w.__railyAdsDeferred=false;if(d.querySelector('script[src*="adsbygoogle.js"]'))return;d.documentElement.dataset.adsenseRequested='true';var s=d.createElement('script');s.async=true;s.src='https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${adsenseClient}';s.crossOrigin='anonymous';s.onload=function(){d.documentElement.dataset.adsenseLoaded='true';};s.onerror=function(){d.documentElement.dataset.adsenseBlocked='true';};d.head.appendChild(s);}function schedule(){cleanup();timer=setTimeout(load,0);}w.__railyAdsDeferred=true;for(var j=0;j<evts.length;j++)w.addEventListener(evts[j],schedule,{once:true,passive:true});if(isMobile){if(d.readyState==='complete'){timer=setTimeout(load,1200);}else{onLoad=function(){onLoad=null;timer=setTimeout(load,1200);};w.addEventListener('load',onLoad,{once:true});}}else{if(d.readyState!=='loading'){timer=setTimeout(load,300);}else{onDcl=function(){onDcl=null;timer=setTimeout(load,300);};d.addEventListener('DOMContentLoaded',onDcl,{once:true});}}})();`,
              }}
            />
          </>
        ) : null}
      </head>
      {gtmId ? <GoogleTagManager gtmId={gtmId} /> : null}
      <body
        className="flex min-h-screen flex-col"
        suppressHydrationWarning
      >
        <NavigationProgress />
        <PwaRegister />
        <SiteHeader />
        <main className="min-w-0 flex-1">{children}</main>
        <SiteFooter />
        <FeedbackWidget site="raily" />
      </body>
    </html>
  );
}
