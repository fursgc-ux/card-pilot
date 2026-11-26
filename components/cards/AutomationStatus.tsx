import type { ReactNode } from "react";
import SectionTitle from "@/components/SectionTitle";

interface Props {
  applePay: boolean;
  sms: boolean;
}

const ICON_PROPS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  className: "h-[18px] w-[18px]",
};

const ITEMS: { key: keyof Props; label: string; hint: string; icon: ReactNode }[] = [
  {
    key: "applePay",
    label: "Apple Pay 自动记账",
    hint: "付款后自动记下卡、商户和金额",
    icon: (
      <svg {...ICON_PROPS}>
        <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
        <path d="M11 18.5h2" />
      </svg>
    ),
  },
  {
    key: "sms",
    label: "银行短信确认",
    hint: "用短信确认金额，补上漏记的交易",
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H9l-5 4z" />
      </svg>
    ),
  },
];

export default function AutomationStatus(props: Props) {
  return (
    <section>
      <SectionTitle title="自动记账" />
      <ul className="surface divide-y divide-slate-100 px-4">
        {ITEMS.map((item) => {
          const installed = props[item.key];
          return (
            <li key={item.key} className="flex items-center gap-3 py-3.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-700">
                {item.icon}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-slate-900">{item.label}</p>
                <p className="text-xs text-slate-500">{item.hint}</p>
              </div>
              {installed ? (
                <span className="shrink-0 text-xs font-medium text-emerald-600">已安装</span>
              ) : (
                <button
                  type="button"
                  className="shrink-0 rounded-full bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white"
                >
                  去安装
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
