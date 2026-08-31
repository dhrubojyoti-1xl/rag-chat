import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

export const metadata = {
  title: "Dizola - Office Document Management System",
  description:
    "Simplify your document management with Dizola. Upload, organise, track expiry, collect e-signatures, and manage your documents in one centralised platform.",
  keywords: [
    "document management",
    "office documents",
    "e-signatures",
    "expiry tracking",
    "document workflow",
  ],
  icons: {
    icon: "/favicon.png",
    shortcut: "/favicon.png",
    apple: "/favicon.png",
  },
  openGraph: {
    title: "Dizola - Office Document Management System",
    description:
      "Simplify your document management with Dizola. Upload, organise, track, and sign — all in one platform.",
    type: "website",
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${inter.variable} antialiased`}>
      <body className="overflow-x-hidden bg-[#0B0F19]" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
