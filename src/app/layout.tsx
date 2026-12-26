import type { Metadata } from "next";
import { Geist_Mono } from "next/font/google";
import "./globals.css";

const mono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "持股盯盘",
  description: "读取持仓，按可改的时间检查走势，并在收盘后整理持股风向。",
  openGraph: {
    title: "持股盯盘",
    description: "读取持仓，按可改的时间检查走势，并在收盘后整理持股风向。",
    locale: "zh_CN",
    type: "website",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN" className={`${mono.variable} h-full antialiased`}>
      <body className="min-h-full bg-background text-foreground">{children}</body>
    </html>
  );
}
