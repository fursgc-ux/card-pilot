import type { Metadata } from "next";
import LoginForm from "@/components/LoginForm";

export const metadata: Metadata = { title: "Card Pilot · 输入访问口令" };

// 网站的门（M4 第 6 小步）：没输过口令的访问都会被 proxy.ts 带到这里
export default function LoginPage() {
  return <LoginForm />;
}
