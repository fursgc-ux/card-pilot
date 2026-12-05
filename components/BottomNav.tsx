"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

// 图标都是自己画的简单线条，不用第三方图标库
const ICON_PROPS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  className: "h-[22px] w-[22px]",
};

const TABS: { href: string; label: string; icon: ReactNode }[] = [
  {
    href: "/",
    label: "助手",
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H9l-5 4z" />
        <path d="M9 10h.01M12 10h.01M15 10h.01" />
      </svg>
    ),
  },
  {
    href: "/cards",
    label: "卡包",
    icon: (
      <svg {...ICON_PROPS}>
        <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
        <path d="M3 10h18M7 15h3" />
      </svg>
    ),
  },
  {
    href: "/transactions",
    label: "交易",
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" />
      </svg>
    ),
  },
];

// 悬浮在底部的胶囊导航栏（助手 / 卡包 / 交易；核对是低频功能，入口在交易页右上角）：离屏幕边缘留一点距离，半透明 + 毛玻璃，下面的内容能隐约透出来
export default function BottomNav() {
  const pathname = usePathname();
  // 输访问口令的页面不显示导航：还没进门（M4 第 6 小步）
  if (pathname === "/login") return null;
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 px-5 pb-[max(12px,env(safe-area-inset-bottom))]">
      <ul className="mx-auto grid max-w-md grid-cols-3 gap-1 rounded-full border border-white/70 bg-white/75 p-1.5 shadow-[0_10px_30px_-10px_rgba(15,23,42,0.25)] backdrop-blur-xl">
        {TABS.map((tab) => {
          // 首页只在正好是 / 时高亮；其他栏目连同下面的子页面一起高亮（核对页属于交易）
          const active = tab.href === "/" ? pathname === "/" : pathname.startsWith(tab.href);
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={`flex flex-col items-center gap-0.5 rounded-full py-1.5 text-[11px] transition-colors ${
                  active ? "bg-slate-900/[0.07] font-semibold text-slate-900" : "text-slate-500"
                }`}
              >
                {tab.icon}
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
