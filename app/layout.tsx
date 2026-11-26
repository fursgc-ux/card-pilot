import type { Metadata } from "next";
import BottomNav from "@/components/BottomNav";
import "./globals.css";

export const metadata: Metadata = {
  title: "Card Pilot · 境外刷卡助手",
  description: "付款前问一句，帮你挑最省钱的国内信用卡",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN" className="h-full antialiased">
      <body className="min-h-full bg-slate-50 text-slate-900">
        <div className="mx-auto flex min-h-screen max-w-md flex-col px-4 pb-20 pt-4">
          {children}
          <p className="mt-4 text-center text-xs text-slate-400">
            推荐仅供参考，不构成金融建议 · 当前为示例数据
          </p>
        </div>
        <BottomNav />
      </body>
    </html>
  );
}
