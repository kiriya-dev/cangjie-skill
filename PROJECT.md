# cangjie-skill

> 把大规模异构材料编译为可追溯、可组合、可按任务 Play 的知识表示，并通过一个入口同时服务 Claude Code 与 Codex。

## 目标

- 保持与 `kangarooking/cangjie-skill` 上游可同步。
- 将原有“材料转多个 Skills”方法升级为单入口 Playable Knowledge Compiler。
- 支持百万字符材料的断点续跑、多尺度建模、增量失效与规模评测。
- 让 Claude Code 与 Codex 共用同一 IR、CLI、知识包和治理证据。
- 与 Learn 建立只读材料投影和明确的知识/学习状态边界。

## 状态

- **Phase**: complete
- **Started**: 2026-07-21
- **Design**: `docs/superpowers/specs/2026-07-21-cangjie-playable-knowledge-design.md`
- **Upstream**: `https://github.com/kangarooking/cangjie-skill.git`
- **Verification**: `docs/verification/2026-07-21-v1-verification.md`
- **Final review**: Merge-ready at `2c7711f`; no Critical or Important findings

## 决策授权

- 项目结构/命名规范 → Kiriya 自己决定
- 架构决策 → 必须和志豪讨论
- 对外发布/删除 → 必须问志豪
- 上游同步 → 保留本地合同和通过回归后可执行
- Learn 权威边界、治理降级、外部副作用 → 不得自行放宽
