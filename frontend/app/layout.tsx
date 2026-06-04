import type { Metadata } from "next";
import { Public_Sans } from "next/font/google";
import "./globals.css";
import { GovBanner, SiteHeader, SiteFooter } from "./components/Chrome";

const publicSans = Public_Sans({
  subsets: ["latin"],
  weight: ["400", "600", "700", "800", "900"],
  variable: "--font-public-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "TTB Label Verification",
  description:
    "Prototype tool for verifying alcohol beverage labels against application data and TTB labeling requirements.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={publicSans.variable}>
      <body>
        <a className="skip-link" href="#main-content">
          Skip to main content
        </a>
        <GovBanner />
        <SiteHeader />
        <main id="main-content" tabIndex={-1}>
          {children}
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}
