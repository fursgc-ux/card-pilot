// 网站的门（M4 第 6 小步）：每个请求到达页面和接口之前，先看有没有通行 cookie（lib/access.ts）。
// 没有的话：打开页面的，带去登录页；调接口的，回 401。
// 快捷指令的记账接口、登录页本身、静态文件不拦（isPublicPath）。
// Next.js 16 起这个文件叫 proxy.ts（以前叫 middleware.ts），默认跑在 Node.js 运行时。

import { NextResponse, type NextRequest } from "next/server";
import {
  ACCESS_COOKIE,
  accessConfig,
  cookieOk,
  isPublicPath,
} from "@/lib/access";

export default async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();

  const config = accessConfig();
  if (await cookieOk(config, request.cookies.get(ACCESS_COOKIE)?.value))
    return NextResponse.next();

  if (pathname.startsWith("/api/"))
    return NextResponse.json(
      { ok: false, error: "要先输访问口令" },
      { status: 401 },
    );
  const login = new URL("/login", request.url);
  login.searchParams.set("next", `${pathname}${search}`);
  return NextResponse.redirect(login);
}

export const config = {
  // 构建产物和网站图标不经过这道门（项目里没有 public/ 文件夹，别的静态文件都在 _next 下面）
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
