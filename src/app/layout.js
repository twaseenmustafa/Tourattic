import { Figtree, Hepta_Slab, Hind_Siliguri } from "next/font/google";
import Uploads from "./uploads";
import Zipping from "./zipping";
import "./globals.css";

const sans = Figtree({ subsets: ["latin"], weight: "variable", variable: "--font-sans", display: "swap" });
const slab = Hepta_Slab({ subsets: ["latin"], weight: "variable", variable: "--font-slab", display: "swap" });
// Bangla names and trips: the two fonts above have no Bangla letters. Loads only when a page needs it.
const bangla = Hind_Siliguri({ subsets: ["bengali"], weight: ["300", "400", "600"], variable: "--font-bangla", display: "swap", preload: false });

export const metadata = {
  metadataBase: new URL(process.env.SHARE_ORIGIN || process.env.APP_ORIGIN || "http://localhost:3000"),
  title: "Tourattic",
  description: "Everyone\u2019s trip photos and videos, in one album. Send one link. Friends add theirs.",
  robots: { index: false },
};

export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#f4f2ee" };

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${sans.variable} ${slab.variable} ${bangla.variable}`}>
      <body>{children}<Uploads /><Zipping /></body>
    </html>
  );
}
