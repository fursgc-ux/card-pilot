import type { Metadata, Viewport } from "next";
import BottomNav from "@/components/BottomNav";
import "./globals.css";

export const metadata: Metadata = {
  title: "Card Pilot · 境外刷卡助手",
  description: "付款前问一句，帮你挑最省钱的国内信用卡",
};

// viewportFit: "cover" 让页面能读到 iPhone 底部横条的安全距离，悬浮导航栏不会被横条挡住；
// themeColor 让 Safari 顶部和底部的工具栏颜色和页面底色一致
export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: "#f2f2f7",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN" className="h-full antialiased">
      <body className="min-h-full bg-canvas text-slate-900">
        {/* 底部留出导航栏的空间，最后一屏内容不会被悬浮导航栏盖住 */}
        <div className="mx-auto flex min-h-screen max-w-md flex-col px-5 pb-[var(--nav-space)] pt-6">
          {children}
        </div>
        <BottomNav />
      </body>
    </html>
  );
}
