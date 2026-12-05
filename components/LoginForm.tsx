"use client";

import { useState, useSyncExternalStore } from "react";

// 只跳回本站的地址，防止有人做一个"登录后跳到别的网站"的链接
function safeNext(): string {
  const next = new URLSearchParams(window.location.search).get("next") ?? "/";
  return next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

// 输访问口令：对了浏览器记住 180 天，回到刚才想去的页面。
// 表单本身也能直接提交给 /api/login：页面脚本还没加载好时点"进入"一样有用（对了进首页），
// 所以按钮不靠脚本判断能不能点，空着不填由浏览器自己拦（required）
export default function LoginForm() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 脚本没加载好时按普通表单提交、口令错了，会跳回 /login?wrong=1：读地址栏补上提示（服务器渲染时当作没有）
  const wrongBefore = useSyncExternalStore(
    () => () => {},
    () => new URLSearchParams(window.location.search).has("wrong"),
    () => false,
  );
  const shown = error ?? (wrongBefore && !code ? "口令不对" : null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) {
        window.location.replace(safeNext());
        return;
      }
      setError(data.error ?? "没进去，再试一次");
    } catch {
      setError("网络不通，再试一次");
    }
    setBusy(false);
  }

  return (
    <main className="flex flex-1 flex-col justify-center">
      <form
        method="post"
        action="/api/login"
        onSubmit={submit}
        className="surface space-y-4 p-6 text-center"
      >
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Card Pilot</h1>
          <p className="mt-1 text-xs text-slate-500">
            这是个人项目，输入访问口令后使用
          </p>
        </div>
        <input
          type="password"
          name="code"
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoComplete="current-password"
          placeholder="访问口令"
          aria-label="访问口令"
          className="h-11 w-full rounded-full bg-slate-100 px-4 text-center text-sm outline-none"
        />
        <button
          type="submit"
          disabled={busy}
          className="h-11 w-full rounded-full bg-slate-900 text-sm font-medium text-white disabled:opacity-40"
        >
          {busy ? "正在核对…" : "进入"}
        </button>
        {shown && <p className="text-xs text-red-600">{shown}</p>}
      </form>
    </main>
  );
}
