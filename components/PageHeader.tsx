import Link from "next/link";
import type { ReactNode } from "react";

interface Props {
  title: string;
  subtitle?: string; // 右侧一句话说明
  action?: ReactNode; // 右侧按钮；有按钮时不显示说明
  backHref?: string; // 有的话，左边显示返回按钮
}

// 所有页面共用的标题栏：大标题在左，说明或按钮在右。
// 统一高度（至少 40px），不管右边放的是小字还是按钮，标题都在同一个位置
export default function PageHeader({ title, subtitle, action, backHref }: Props) {
  return (
    <header className="flex min-h-10 items-center gap-3">
      {backHref && (
        <Link
          href={backHref}
          aria-label="返回"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-slate-700 shadow-[0_1px_3px_rgba(15,23,42,0.1)]"
        >
          <svg
            viewBox="0 0 24 24"
            className="h-[18px] w-[18px]"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="m15 6-6 6 6 6" />
          </svg>
        </Link>
      )}
      <h1 className="shrink-0 text-2xl font-bold tracking-tight">{title}</h1>
      <div className="ml-auto min-w-0">
        {action ?? (subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>)}
      </div>
    </header>
  );
}
