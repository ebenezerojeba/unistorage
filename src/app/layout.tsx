import type { Metadata } from "next";
import { Geist_Mono, Inter, Plus_Jakarta_Sans } from "next/font/google";
import { Toaster } from "sonner";
import { MotionProvider } from "@/components/motion/motion-provider";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "STORESPACE: Trusted storage in Nigeria", template: "%s · STORESPACE" },
  description: "Find trusted storage spaces for your bags, boxes, furniture and other belongings. Store for days, weeks or months.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-NG" className={`${inter.variable} ${jakarta.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-card focus:shadow-lift focus:px-3 focus:py-2">
          Skip to content
        </a>
        <MotionProvider>{children}</MotionProvider>
        <Toaster richColors position="top-center" toastOptions={{ style: { borderRadius: "14px" } }} />
      </body>
    </html>
  );
}
