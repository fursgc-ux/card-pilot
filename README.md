<div align="center">
  <img src="docs/images/logo.svg" width="96" alt="Card Pilot"/>
  <h1>Card Pilot</h1>
  <p><b>境外刷国内信用卡，付款前问一句：这笔刷哪张最省。</b></p>
  <p>为持有中国大陆信用卡、在境外消费的用户设计的信用卡优惠决策助手</p>
  <p>
    <img src="https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs" alt="Next.js"/>
    <img src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white" alt="TypeScript"/>
    <img src="https://img.shields.io/badge/LLM-DeepSeek-4D6BFE" alt="DeepSeek"/>
    <img src="https://img.shields.io/badge/DB-Supabase-3FCF8E?logo=supabase&logoColor=white" alt="Supabase"/>
    <img src="https://img.shields.io/badge/Deploy-Vercel-000000?logo=vercel" alt="Vercel"/>
    <a href="https://github.com/fursgc-ux/card-pilot/actions/workflows/ci.yml"><img src="https://github.com/fursgc-ux/card-pilot/actions/workflows/ci.yml/badge.svg" alt="CI"/></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT License"/></a>
  </p>
</div>

## 界面一览

### 付款前：问一句，就知道刷哪张

<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/images/home.png" width="250" alt="首页"/><br/>
      <b>首页</b><br/>
      <sub>本月省了多少，哪张卡该核对了</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/images/chat.png" width="250" alt="日常消费"/><br/>
      <b>日常消费</b><br/>
      <sub>说出商户和金额，给出最省的卡</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/images/big-purchase.png" width="250" alt="大额消费"/><br/>
      <b>大额消费</b><br/>
      <sub>推荐用卡，附下单前检查清单</sub>
    </td>
  </tr>
</table>

### 付款后：自动记账，返现到没到一看便知

<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/images/transactions.png" width="250" alt="交易与进度"/><br/>
      <b>交易与进度</b><br/>
      <sub>自动记账，每个活动还剩多少额度</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/images/reconcile.png" width="250" alt="核对账单"/><br/>
      <b>核对账单</b><br/>
      <sub>逐笔比对返现，排查少返原因</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/images/cards.png" width="250" alt="卡包"/><br/>
      <b>卡包</b><br/>
      <sub>每个活动标明来源和核实日期</sub>
    </td>
  </tr>
</table>

<p align="center"><sub>截图中的卡片、交易和金额均为示例数据</sub></p>

## 为什么做 Card Pilot

在境外刷中国大陆的信用卡，每家银行都有自己的境外返现活动：笔笔返、首笔返、月度封顶、需要报名、活动之间不叠加、按什么币种入账……同一笔 58 澳元的超市消费，刷对卡和刷错卡差的可能是十几块钱，一年下来就是几百块。

这些规则散落在各家银行 App 和活动页里，自己算很费劲。Card Pilot 把它们整理成卡库，在你每次付款前算出最省的刷法，付款后自动记账，再帮你核对返现有没有真的到账。

**目标是省钱，不是把活动返现拿满。**

## 功能

### 💬 问一句，告诉你刷哪张

在对话框里说"Coles 58 澳元刷哪张"，Card Pilot 会按卡库里当期的活动规则和你本月已用的额度，算出用哪张卡、哪种支付方式最省，并把要注意的事说清楚：要不要报名、快封顶了、这家商户可能不在活动范围。

- 支持打字、语音，常去的商户一点就问
- 能接着追问、换话题，记得上下文
- 电脑、机票这类大额消费，会联网比较几家渠道的价格，再按单笔上限、手续费和附加费、外币页面别选人民币付款三项检查，给出下单前清单

### 🧾 付款后自动记账

iPhone 快捷指令在 Apple Pay 付款后把交易发给 Card Pilot，收到银行短信时再确认一遍，两边对上才算"已确认"。退款会自动从活动进度里扣回。

### 📊 活动进度一目了然

每个活动这个月刷了多少、预计返多少、还剩多少额度、离活动结束还有几天，都在交易页上。

### 🔍 核对账单，返现到没到一看便知

上传信用卡账单截图，Card Pilot 逐笔比对，分成**一致 / 返现对不上 / 漏记 / 记录有账单没有**四类：

- 返现少了，先由代码排查原因：额度用满、活动资金池用完、还在到账期、报名前刷的、商户类别可能不算
- 你确认后结果写回记录：补记漏掉的、删掉记错的、"这笔不返"按 0 算进度
- 确认"这家不在活动范围"后，以后的推荐不再算这家店的这个活动
- 离上次核对满一个月，或者两边记录对不上时，首页和交易页会提醒你

### 🤖 在桌面 AI 应用里也能用

Card Pilot 的计算能力做成了 MCP 服务，接入 Claude 桌面版等支持 MCP 的 AI 应用后，可以直接在里面问"中行线下 3% 这个月还剩多少"，详见[下文](#在-ai-应用端使用mcp)。

## 工作原理

```mermaid
flowchart LR
    Q["你的问题"] --> A["对话 Agent<br/>DeepSeek"]
    A -- 调用工具 --> E["规则引擎<br/>返现 · 手续费 · 额度"]
    E --> L[("卡库<br/>9 张卡 · 19 个活动")]
    E --> D[("交易与进度<br/>Supabase")]
    A --> V["代码核对回答<br/>里的每个数字"]
    V --> R["推荐卡片"]

    P["Apple Pay<br/>快捷指令"] --> I["记账接口"]
    S["银行短信"] --> I
    I --> D

    B["账单截图"] --> O["DeepSeek 视觉<br/>读出日期 · 商户 · 金额"]
    O --> M["逐笔匹配<br/>原因诊断"]
    M -- 你确认后写回 --> D
```

几条贯穿整个项目的设计原则：

| 原则 | 怎么落实 |
| --- | --- |
| **模型负责理解，代码负责算钱** | 所有金额（返现、手续费、剩余额度）都由规则引擎计算，大模型只能引用；回答里出现的数字由代码逐一核对，对不上就让模型改写，仍不过就换成代码写的话 |
| **数据可追溯** | 每条活动都记着来源链接、来源类型（官方 / 社区）、有效期和最近核实日期，过期活动不参与推荐 |
| **用评测选方案** | 每个用到模型的环节，先建评测集再选型；调试集用来改，验收集只在定版时跑 |
| **隐私优先** | 不收集卡号，不处理验证码短信，账单截图读完即丢，只保存识别出的字段 |

## 质量与评测

用到大模型的地方都先建评测集，用评测结果来选方案，而不是凭感觉：

- **标准答案人工手算**：推荐哪张卡的标准答案，由人按卡库规则逐题手算，不拿规则引擎自己的输出来对答案。
- **调试集和验收集分开**：调试集用来发现问题、改进方案；验收集平时不看、不调，只在定版时跑。验收题一旦拿来改过方案，就挪进调试集，再补新题。
- **代码判分为主，模型裁判为辅**：推荐的卡、调了哪些工具、参数对不对由代码判；回答有没有讲到要点，再请另一个模型当裁判。
- **先定门槛，再比成本**：比如账单截图识别，金额和类型必须全对才算过线；几家模型都过线时，选最便宜、最快的那家。
- **连跑多遍看稳定性**：同一套题连跑几遍，每一遍都要过，不只看一次的结果。
- **上线前用真模型走完整条链路**：比如账单核对，从读截图、逐笔匹配到确认写回，用示例记录在内存里完整跑一遍。
- **单元测试兜底**：规则引擎、记账合并、账单匹配、原因诊断、写回记录、提醒都有单元测试；每次推送由 GitHub Actions 自动跑单元测试、类型检查、代码规范和卡库数据检查。

## 快速开始

需要 Node.js 22 或以上。

```bash
git clone https://github.com/fursgc-ux/card-pilot.git
cd card-pilot
npm install
cp .env.example .env.local   # 按文件里的说明填写需要的密钥
npm run dev                  # 打开 http://localhost:3000
```

### 部署

部署在 Vercel，推送到 `main` 自动上线；数据库用 Supabase，建表语句在 `supabase/migrations/`。手机上的自动记账快捷指令，按[快捷指令设置](docs/快捷指令设置.md)配置。

## 项目结构

```
app/              页面和接口（Next.js App Router）
  api/chat        对话 Agent
  api/ingest      Apple Pay、银行短信记账
  api/reconcile   账单核对、确认写回
  api/mcp         网址版 MCP
components/       界面组件
lib/
  recommend/      规则引擎：哪张卡最省
  chat/           对话 Agent、回答核对
  transactions/   记账、活动进度、存储
  statement/      账单截图识别、逐笔匹配、原因诊断、提醒
  mcp/            MCP 服务
data/cards/       卡库和活动规则（JSON，带来源和核实日期）
evals/            评测集
docs/             PRD、开发进度、评测报告、调研
.github/          自动测试（GitHub Actions）
```

## 在 AI 应用端使用（MCP）

Card Pilot 的计算能力做成了一个 MCP 服务。Claude 桌面版等支持 MCP 的 AI 应用接上后，可以直接问"Coles 58 刀刷哪张"，由 Card Pilot 的卡库和规则引擎算出结果。下面以 Claude 为例。

- 开放 4 个工具，都只读、不调模型：`list_cards`（卡和活动清单）、`recommend_card`（算哪张卡最省）、`card_progress`（活动进度）、`campaign_rules`（活动规则）。
- 金额由代码算好，AI 应用只引用结果；问题里带卡号或验证码时，服务直接拦下，不往下算。
- 有两种接法：网址版（不用装任何东西）和本机版（在自己电脑上跑），工具是同一份（`lib/mcp/server.ts`）。

### 方式一：网址版

网址：`https://card-pilot-ten.vercel.app/api/mcp`

- **演示日期**：线上把"今天"固定在 2026-12-12（环境变量 `NEXT_PUBLIC_DEMO_TODAY`），卡库里的示例活动都在 2026-12-31 到期，固定日期后仍能完整演示。
- **不带口令**：一位示例用户的三张卡和报名状态（`data/mock/cards.ts`），额度按都没用算。谁都能连，结果末尾标着"演示数据"。
- **带 `Authorization: Bearer <MCP 口令>`**：作者自己的账户，已用额度从线上的交易记录算，结果末尾标着"真实账户"。口令不对直接拒绝（401），不会退回示例数据。MCP 口令（`CARD_PILOT_MCP_TOKEN`）和记账口令分开，只能读、不能写。

在 Claude 网页版或桌面版里加：Customize → Connectors → Add custom connector，填上面的网址，Authentication 选 No sign-in。要用真实数据，在 Request headers 里加 `authorization`，值填 `Bearer ` 加口令（这一栏还在测试，不是每个账号都有）。

在 Claude Code 里加：

```bash
claude mcp add --transport http card-pilot https://card-pilot-ten.vercel.app/api/mcp
# 要真实数据：后面加 --header "Authorization: Bearer <MCP 口令>"
```

试跑（三种情况各连一次：不带口令、带 `.env.local` 里的口令、带错的口令）：`CARD_PILOT_BASE_URL=https://card-pilot-ten.vercel.app npm run try:mcp-http`

### 方式二：本机版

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

## 隐私与安全

- **不收集卡号**：任何地方都没有卡号输入框，只用卡片名称或尾号
- **不处理验证码**：收到含验证码的短信一律不处理、不上传、不记录
- **截图不保存**：账单截图只在一次请求的内存里，读完就丢，只保存识别出的日期、商户、金额
- **日志不记内容**：服务器日志只记数量（几张图、几行、几项），不记商户和金额
- **数据库最小权限**：所有表开启行级安全、不写放行规则，只有服务器能读写
- **访问控制**：线上需要访问口令；记账、MCP 各有独立口令，MCP 口令只能读

## 用户研究

> 以下两轮都是 **AI 模拟**的用户研究，人物和回答都不是真实数据，只用来检查访谈设计、提前发现问题。产品的真实效果需要真人数据另外验证。

- **20 位目标用户访谈**（[分析](docs/访谈分析-模拟20人.md)）：访谈前先定好判断标准。整体看三个假设都不成立；按"在用几张国内卡"分群后，多卡用户的需求很强，因此把目标人群收窄到"多卡 + 参加返现活动"的用户。
- **5 位用户使用演示**（[提纲](docs/试用演示提纲.md)、[反馈](docs/试用反馈-模拟.md)）：能讲清推荐理由的人，付款前仍卡在"我到底报没报名"。据此在推荐卡片上加了一行说明：算进去的活动是按你在卡包里标的"已报名"算的。

## 文档

| 文档 | 内容 |
| --- | --- |
| [PRD](docs/PRD.md) | 产品需求、目标用户、里程碑 |
| [开发进度](docs/开发进度.md) | 每一步做了什么、为什么这样选、怎么验证 |
| [评测报告](docs/评测报告-M3.md) | 对话推荐的评测方法和结果 |
| [银行账单截图调研](docs/调研-银行账单截图.md) | 三家银行账单的格式差异 |
| [快捷指令设置](docs/快捷指令设置.md) | 手机上配置自动记账 |

## 免责声明

本项目的推荐结果仅供参考，不构成任何金融建议。活动规则以发卡行官方公布为准。本项目与文中提到的任何银行、商户均无关联。

## 许可证

[MIT](LICENSE)
