import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Nunito } from "next/font/google";
import { BRAND } from "@/brand/brand.config";
import { brandToCss } from "@/brand/to-css-vars";
import { Providers } from "./providers";
import "./globals.css";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });
const nunito = Nunito({ variable: "--font-nunito", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const fontVar = BRAND.font === "nunito" ? "var(--font-nunito)" : "var(--font-geist)";

export const metadata: Metadata = {
  title: `${BRAND.businessName} · POS`,
  description: `Punto de venta de ${BRAND.businessName}`,
};

export const viewport: Viewport = {
  themeColor: BRAND.colors.background,
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es-CO"
      className={`${geist.variable} ${nunito.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <style
          // El documento de marca manda: sus variables pisan las de globals.css.
          dangerouslySetInnerHTML={{
            __html: `${brandToCss(BRAND)}html:root{--font-sans:${fontVar};}`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
