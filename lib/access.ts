// 网站访问口令（M4 第 6 小步，项目主人定，2026-12-06）：网址是公开的，输对口令才能进，进去就是真实数据。
// Vercel 免费版没有自带的密码保护，所以自己写：proxy.ts 在每个请求到达页面和接口之前先看有没有通行 cookie。
//
// - 口令只放在环境变量 SITE_ACCESS_CODE 里（Vercel 后台和 .env.local），代码和仓库里都没有；
// - cookie 里存的不是口令本身，而是用口令算出来的一串签名（HMAC）：cookie 被看到也推不出口令；换了口令，旧 cookie 自动失效；
// - 没配口令时：本机开发不拦（方便试跑）；线上一律拦住，宁可打不开也不裸奔；
// - 快捷指令的记账接口（/api/ingest/...）不看这个 cookie，用自己的记账口令（Bearer）。

export const ACCESS_COOKIE = "cp_access";
export const ACCESS_DAYS = 180;
const MIN_LENGTH = 10;

const encoder = new TextEncoder();

const toHex = (buffer: ArrayBuffer) =>
  [...new Uint8Array(buffer)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

// 通行 cookie 的值：以口令为钥匙，对一段固定文字做 HMAC-SHA256
export async function accessToken(code: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(code),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(
    await crypto.subtle.sign(
      "HMAC",
      key,
      encoder.encode("card-pilot-access-v1"),
    ),
  );
}

// 两串比较时间固定，不因为前几位对上就快一点（防止一位一位试）
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type AccessConfig =
  | { mode: "open" } // 本机开发、没配口令：不拦
  | { mode: "locked"; code: string }
  | { mode: "misconfigured" }; // 线上没配口令，或者口令太短：一律拦住

export function accessConfig(
  env: { SITE_ACCESS_CODE?: string; NODE_ENV?: string } = process.env,
): AccessConfig {
  const code = env.SITE_ACCESS_CODE?.trim() ?? "";
  if (code.length >= MIN_LENGTH) return { mode: "locked", code };
  if (!code && env.NODE_ENV !== "production") return { mode: "open" };
  return { mode: "misconfigured" };
}

export async function cookieOk(
  config: AccessConfig,
  cookie: string | undefined,
): Promise<boolean> {
  if (config.mode === "open") return true;
  if (config.mode !== "locked" || !cookie) return false;
  return sameText(cookie, await accessToken(config.code));
}

export async function codeOk(
  config: AccessConfig,
  attempt: string,
): Promise<boolean> {
  if (config.mode !== "locked") return false;
  // 比的是两边的签名，不直接比口令：长度不同也不会提前露馅
  return sameText(
    await accessToken(attempt.trim()),
    await accessToken(config.code),
  );
}

// 哪些地址不用通行 cookie：登录页和登录接口本身、快捷指令的记账接口、网址版 MCP（别的 AI 助手没法登录，
// 由它自己按 MCP 口令决定给示例还是真实数据）、页面要用的静态文件
export function isPublicPath(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname === "/api/login" ||
    pathname.startsWith("/api/ingest/") ||
    pathname === "/api/mcp" ||
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico"
  );
}

// 接口里再查一遍（不只靠 proxy.ts 一道门：Next.js 文档建议安全检查尽量靠近数据）
export async function apiDenied(request: Request): Promise<Response | null> {
  const config = accessConfig();
  const cookie = request.headers
    .get("cookie")
    ?.split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${ACCESS_COOKIE}=`))
    ?.slice(ACCESS_COOKIE.length + 1);
  if (await cookieOk(config, cookie)) return null;
  return Response.json({ ok: false, error: "要先输访问口令" }, { status: 401 });
}
