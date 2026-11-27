# 卡库体检的测试样本

两组故意写错的示例数据（全部是假数据），用来确认 `npm run check:cards` 能把问题查出来。

| 目录 | 埋了什么错 | 应该查出 |
| --- | --- | --- |
| `broken-format/` | 比例写成 2、日期写成 2026/12/31、有上限却没写按卡还是按户、卡没写能不能绑 Apple Pay | 4 条"必须改" |
| `broken-links/` | 活动指向不存在的卡、写了不存在的不能同享活动、银行活动对应的银行卡库里没有、活动已结束、快结束、57 天没核实、只有社区来源 | 2 条"必须改"、4 条"该处理"、1 条"社区来源" |

运行（固定"今天"为 2026-11-27，结果才能复现）：

```
npm run check:cards -- --dir evals/card-check/broken-format --today 2026-11-27
npm run check:cards -- --dir evals/card-check/broken-links --today 2026-11-27
```
