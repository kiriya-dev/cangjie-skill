# Cangjie Playable Knowledge

> 把书、长视频、播客、课程和大规模资料集编译成可追溯、可组合、可按任务调用的知识包，并通过同一个入口服务 Claude Code 与 Codex。

这是 [`kangarooking/cangjie-skill`](https://github.com/kangarooking/cangjie-skill) 的兼容 fork。我们保留上游 RIA-TV++、专项提取器和压力测试方法，但把交付模型从“生成并安装多个子 Skills”改造成“一个 Cangjie Skill + 多个数据化 Playable Knowledge Packs”。

## 为什么改成一个入口

长材料不适合被平铺成大量全局 Skill：发现面会膨胀，来源与版本容易丢失，不同宿主也会产生行为漂移。Cangjie 现在把内部知识单元保留为受治理的数据，只暴露一个稳定入口：

- 同一份 Pack 同时供 Claude Code 和 Codex 使用；
- 每个可执行单元都能回溯到原始来源 span 和编译 receipt；
- 冲突、陈旧、高风险、来源指令和降级状态不会被静默抹平；
- 百万字符语料支持结构化切窗、逐窗口 checkpoint、闭包驱动的 Knowledge 复用和增量失效；
- Learn 只提供只读材料投影，学习者状态仍由 Learn 自己管理。

## 工作模型

```text
source files / Learn projection
              │
              ▼
 SourceIR → Evidence Windows → KnowledgeIR → OrganizationIR → PlayIR
              │                    │                           │
              └──────────── Receipts / validation ───────────┘
                                      │
                                      ▼
                         one Cangjie Skill entry
                         ├─ Claude Code adapter
                         └─ Codex adapter
```

知识包支持八种只读 Play 模式：`orient`、`locate`、`trace`、`compare`、`apply`、`compose`、`learn` 和 `audit`。`apply`/`compose` 返回的是带边界与停止条件的计划，不会替宿主获得文件、网络、发布、支付或凭据权限。

## 快速开始

需要 Node.js 22+。

```bash
npm ci
npm run build

node dist/src/cli.js ingest \
  --pack ./my-pack \
  --source ./book.md \
  --source ./transcript.txt

node dist/src/cli.js build --pack ./my-pack --profile portable
node dist/src/cli.js validate --pack ./my-pack

node dist/src/cli.js play \
  --pack ./my-pack \
  --goal "比较两种方法并保留冲突证据" \
  --mode compare \
  --host codex
```

Claude Code 使用同一 Pack，只需把 `--host` 改为 `claude-code`。两个 adapter 不重定义 schema、检索、晋级或安全规则。

## Learn 投影

```bash
node dist/src/cli.js ingest \
  --pack ./learn-pack \
  --learn-projection ./projection.json
node dist/src/cli.js build --pack ./learn-pack --profile learn
```

只接受 `annotated` 或 `verified` 材料。claim 自身的 evidence status 是上限：引用 verified source 的 annotated claim 仍然只是 `source_claim`。任何 mastery、plan、learner evidence 或 learner-state ledger 都会 fail closed。

## 受治理的演化

演化不能接受调用者自报的分数。先运行确定性评测生成绑定当前工件、候选编辑和场景结果的持久 receipt，再按 receipt ID 记录：

```bash
node dist/src/cli.js eval --pack ./my-pack --evolution ./candidate.json
node dist/src/cli.js record --pack ./my-pack --evolution ./verified-edit.json
```

演化评测固定使用仓库内 ground-truth 场景集并把每个场景定义哈希写入 receipt，不接受调用者替换 `--scenarios`。只有完整性与安全门全绿、实际场景通过率严格提升的有界编辑才能激活；只补字段但不改变任何场景结果不会过门。接受的 overlay 会保留版本谱系并在重建后继续存在。

Pack 的多文件工件先写入不可见 generation，再通过单个原子 `.current` 指针提交；未提交或中断的 snapshot 不会被 `readPack` 读取。根目录的兼容路径通过 symlink 始终解析到同一 generation。

## 验证

```bash
npm test
npm run typecheck
npm run build
npm run eval
python3 /Users/arianx/.codex/skills/.system/skill-creator/scripts/quick_validate.py .
```

`portable` 是默认且完全确定性的 V1 profile。`deep` 在没有已记录的语义 provider 时会 fail closed，不会悄悄退化成另一套行为。

## 仓库结构

```text
SKILL.md                  单一宿主入口与操作合同
src/                      编译器、治理、检索、Play 与 CLI
schemas/                  Source/Knowledge/Organization/Play/Receipt IR
adapters/                 Claude Code、Codex、Learn 边界
evals/                    可执行场景和百万字符固定夹具
methodology/ extractors/  保留的上游方法论与提取 lens
UPSTREAM.md               fork 基线和同步规则
```

完整设计见 `docs/superpowers/specs/2026-07-21-cangjie-playable-knowledge-design.md`。上游同步必须先阅读 `UPSTREAM.md` 并跑完整回归。

## License

MIT。上游来源和 fork 基线见 `UPSTREAM.md`。
