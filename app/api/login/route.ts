// 输访问口令：POST /api/login（M4 第 6 小步）。
// 对了就发一个通行 cookie（存 180 天，只有服务器能读，页面上的脚本拿不到）；错了等一会儿再回，拖慢一个个试的人。
// 两种提交方式都收：
// - 页面脚本已经加载好：发 JSON { "code": "..." }，回 JSON；
// - 页面脚本还没加载好（手机网慢、开发服务器刚重启）：浏览器按普通表单提交，对了跳到首页，错了跳回登录页并提示。

import {
  ACCESS_COOKIE,
  ACCESS_DAYS,
  accessConfig,
  accessToken,
  codeOk,
} from "@/lib/access";

const WRONG_DELAY_MS = 800;

// 普通表单提交时的跳转（303：让浏览器用 GET 打开新地址）
const goTo = (location: string, cookie?: string) =>
  new Response(null, {
    status: 303,
    headers: { location, ...(cookie ? { "set-cookie": cookie } : {}) },
  });

export async function POST(request: Request) {
  const isForm = (request.headers.get("content-type") ?? "").includes(
    "application/x-www-form-urlencoded",
  );
  const config = accessConfig();
  if (config.mode === "misconfigured")
    return Response.json(
      { ok: false, error: "网站还没配好访问口令" },
      { status: 503 },
    );
  if (config.mode === "open")
    return isForm ? goTo("/") : Response.json({ ok: true });

  let code = "";
  if (isForm) {
    const form = await request.formData().catch(() => null);
    code = String(form?.get("code") ?? "");
  } else {
    const body = (await request.json().catch(() => null)) as {
      code?: unknown;
    } | null;
    code = typeof body?.code === "string" ? body.code : "";
  }
  if (!(await codeOk(config, code.slice(0, 200)))) {
    await new Promise((resolve) => setTimeout(resolve, WRONG_DELAY_MS));
    return isForm
      ? goTo("/login?wrong=1")
      : Response.json({ ok: false, error: "口令不对" }, { status: 401 });
  }

  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const cookie = `${ACCESS_COOKIE}=${await accessToken(config.code)}; Path=/; Max-Age=${ACCESS_DAYS * 86400}; HttpOnly; SameSite=Lax${secure}`;
  if (isForm) return goTo("/", cookie);
  const response = Response.json({ ok: true });
  response.headers.set("set-cookie", cookie);
  return response;
}
