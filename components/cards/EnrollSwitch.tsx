interface Props {
  on: boolean;
  onToggle: () => void;
}

// iOS 风格的开关：用户在银行 App 报名后，回来把这里打开，推荐和活动进度才会按"已报名"计算
export default function EnrollSwitch({ on, onToggle }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="我已在银行 App 报名"
      onClick={onToggle}
      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 ${
        on ? "bg-emerald-500" : "bg-slate-200"
      }`}
    >
      <span
        className={`absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow-[0_2px_4px_rgba(15,23,42,0.2)] transition-transform duration-200 ${
          on ? "translate-x-5" : ""
        }`}
      />
    </button>
  );
}
