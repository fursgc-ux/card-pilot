import type { ReactNode } from "react";

interface Props {
  title: string;
  count?: number; // 标题后面的灰色数字，比如"我的卡 3"
  action?: ReactNode; // 右侧的小按钮，比如"+ 手动补录"
}

// 所有分区共用的小标题：和下面的模块固定隔 10px，固定高度 28px，
// 有没有右侧按钮，各分区的标题都一样高，页面节奏才整齐
export default function SectionTitle({ title, count, action }: Props) {
  return (
    <div className="mb-2.5 flex min-h-7 items-center justify-between gap-3 px-1">
      <h2 className="text-[15px] font-semibold">
        {title}
        {count !== undefined && <span className="ml-1.5 font-normal text-slate-400">{count}</span>}
      </h2>
      {action}
    </div>
  );
}
