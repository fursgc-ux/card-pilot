interface Props {
  applePay: boolean;
  sms: boolean;
}

const ITEMS = [
  { key: "applePay", label: "Apple Pay 自动记账", hint: "付款后自动记下卡、商户和金额" },
  { key: "sms", label: "银行短信确认", hint: "用短信确认金额，补上漏记的交易" },
] as const;

export default function AutomationStatus(props: Props) {
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium text-slate-700">自动记账</h2>
      <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
        {ITEMS.map((item) => {
          const installed = props[item.key];
          return (
            <li key={item.key} className="flex items-center justify-between gap-3 px-4 py-3">
              <div>
                <p className="text-sm text-slate-800">{item.label}</p>
                <p className="text-xs text-slate-500">{item.hint}</p>
              </div>
              {installed ? (
                <span className="shrink-0 text-xs text-emerald-700">已安装</span>
              ) : (
                <button
                  type="button"
                  className="shrink-0 rounded-full bg-slate-900 px-3 py-1 text-xs text-white"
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
