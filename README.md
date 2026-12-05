# Card Pilot · 境外信用卡消费优惠决策助手

帮在境外用 Apple Pay 的中国留学生，在每次刷国内信用卡之前，算出用哪张卡、哪种支付方式，实际成本最低。

> 状态：开发中（Mock 原型阶段）

## 文档

- [产品需求文档 PRD](docs/PRD.md)

## 技术栈

Next.js · TypeScript · Tailwind CSS · Vercel AI SDK · DeepSeek · Supabase · Vercel

## 在 Claude 里用 Card Pilot（MCP，本机演示）

Card Pilot 的计算能力做成了一个 MCP 服务，Claude 桌面版接上后，可以直接问"Coles 58 刀刷哪张"，由 Card Pilot 的卡库和规则引擎算出结果。

- 开放 4 个工具，都只读、不调模型，不需要任何密钥：`list_cards`（卡和活动清单）、`recommend_card`（算哪张卡最省）、`card_progress`（活动进度）、`campaign_rules`（活动规则）。
- 用的是一位示例用户的三张卡和报名状态（`data/mock/cards.ts`），不是真实账户。
- 金额由代码算好，Claude 只引用结果；问题里带卡号或验证码时，服务直接拦下，不往下算。

接入步骤（macOS，需要 Node.js 和 Claude 桌面版）：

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
