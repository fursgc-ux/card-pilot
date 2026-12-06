# Card Pilot · 境外信用卡消费优惠决策助手

帮在境外用 Apple Pay 的中国留学生，在每次刷国内信用卡之前，算出用哪张卡、哪种支付方式，实际成本最低。

> 状态：开发中（Mock 原型阶段）

## 文档

- [产品需求文档 PRD](docs/PRD.md)

## 技术栈

Next.js · TypeScript · Tailwind CSS · Vercel AI SDK · DeepSeek · Supabase · Vercel

## 在 Claude 里用 Card Pilot（MCP）

Card Pilot 的计算能力做成了一个 MCP 服务，Claude 接上后，可以直接问"Coles 58 刀刷哪张"，由 Card Pilot 的卡库和规则引擎算出结果。

- 开放 4 个工具，都只读、不调模型：`list_cards`（卡和活动清单）、`recommend_card`（算哪张卡最省）、`card_progress`（活动进度）、`campaign_rules`（活动规则）。
- 金额由代码算好，Claude 只引用结果；问题里带卡号或验证码时，服务直接拦下，不往下算。
- 有两种接法：网址版（不用装任何东西）和本机版（在自己电脑上跑），工具是同一份（`lib/mcp/server.ts`）。

### 网址版

网址：`https://card-pilot-ten.vercel.app/api/mcp`

- **不带口令**：一位示例用户的三张卡和报名状态（`data/mock/cards.ts`），额度按都没用算。谁都能连，结果末尾标着"演示数据"。
- **带 `Authorization: Bearer <MCP 口令>`**：项目主人自己的账户，已用额度从线上的交易记录算，结果末尾标着"真实账户"。口令不对直接拒绝（401），不会退回示例数据。MCP 口令（`CARD_PILOT_MCP_TOKEN`）和记账口令分开，只能读、不能写。

在 Claude 网页版或桌面版里加：Customize → Connectors → Add custom connector，填上面的网址，Authentication 选 No sign-in。要用真实数据，在 Request headers 里加 `authorization`，值填 `Bearer ` 加口令（这一栏还在测试，不是每个账号都有）。

在 Claude Code 里加：

```bash
claude mcp add --transport http card-pilot https://card-pilot-ten.vercel.app/api/mcp
# 要真实数据：后面加 --header "Authorization: Bearer <MCP 口令>"
```

试跑（三种情况各连一次：不带口令、带 `.env.local` 里的口令、带错的口令）：`CARD_PILOT_BASE_URL=https://card-pilot-ten.vercel.app npm run try:mcp-http`

### 本机版

用示例用户的数据，不需要任何密钥。接入步骤（macOS，需要 Node.js 和 Claude 桌面版）：

1. 下载仓库并安装依赖：`npm install`
2. 先试跑服务：`npm run try:mcp`。能看到"工具 4 个"和几次调用结果，就说明服务正常
3. 在终端运行 `which node`，记下 Node.js 的完整路径
4. 打开 Claude 桌面版的设置（屏幕顶部菜单栏里的 Claude → Settings…），进入 Developer → Edit Config，在 `claude_desktop_config.json` 的 `mcpServers` 里加上下面这段。把路径换成你自己的，必须写完整路径：

   ```json
   {
     "mcpServers": {
       "card-pilot": {
         "command": "/opt/homebrew/bin/node",
         "args": [
           "/Users/你的用户名/card-pilot/node_modules/tsx/dist/cli.mjs",
           "--tsconfig",
           "/Users/你的用户名/card-pilot/tsconfig.json",
           "/Users/你的用户名/card-pilot/scripts/mcp-server.ts"
         ]
       }
     }
   }
   ```

5. 完全退出 Claude 桌面版再重新打开，在对话框的连接器列表里能看到 card-pilot
6. 试着问："Coles 58 刀刷哪张卡？""中行线下 3% 这个月还剩多少？"

连不上时，看 `~/Library/Logs/Claude/mcp-server-card-pilot.log` 里的报错。

## 免责声明

本项目的推荐结果仅供参考，不构成任何金融建议。活动规则以发卡行官方公布为准。
