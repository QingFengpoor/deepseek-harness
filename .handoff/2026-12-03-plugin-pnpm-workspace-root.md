# 修复计划：插件 profile workspace 根依赖安装

## 目标

当 Plugin Manager 或 `dsh plugin` 在声明 `pnpm-workspace.yaml` 的 profile 中执行 `pnpm add` / `pnpm remove` 时，显式将 profile workspace root 作为依赖操作目标，避免 pnpm 以 `ERR_PNPM_ADDING_TO_ROOT` 拒绝操作。没有 workspace 文件的 profile 保持既有参数与行为。

## 允许修改范围

- `packages/boot/plugin-manager/src/operations.ts`：在共享 profile pnpm 操作入口处理参数。
- `packages/boot/plugin-manager/tests/operations.spec.ts` 与必要的 manager regression tests：验证 workspace/non-workspace 的 add/remove argv。
- `packages/boot/plugin-manager/README.md`、`README.zh.md`、`README.i18n.yaml`：同步准确描述该行为。

不修改当前运行 profile、安装目录、桌面仓库、启动/服务配置、pnpm workspace 内容或用户连接器包；不实际联网安装连接器，不重启 DSH，不构建/切换发布版本。

## 实现方案

在 `runProfilePnpm` 共享入口发现 profile 根 `pnpm-workspace.yaml`。仅当命令是 `add` 或 `remove`、且没有调用者已传 `--workspace-root` / `-w` 时，在对应子命令参数中追加 `--workspace-root`。保留 registry、save-exact、调用者参数与命令顺序；`view`、`install`、`update` 等操作不改动。

## 验收条件

1. **Workspace add**：在临时 profile 创建 `pnpm-workspace.yaml`，通过真实 `runProfilePnpm` 测试桩执行 add；断言传给 pnpm 的 argv 包含且仅包含一个 `--workspace-root`，并确认 pnpm mock 成功、依赖协调既有断言通过。
2. **Workspace remove**：同一 profile 执行 remove；断言 argv 明确指定 workspace root，操作结果和文件恢复/协调行为通过。
3. **普通 profile 回归**：没有 `pnpm-workspace.yaml` 时 add/remove argv 与原行为完全相同；`view`/`install` 等命令未被注入 workspace 参数。
4. **显式参数边界**：调用者已传 `-w` 或 `--workspace-root` 时不重复添加；其他参数如 registry、`--save-exact` 保留。
5. **定向测试**：运行 plugin-manager 的 operations/manager 测试，逐项记录命令、退出码和结果。
6. **文档/静态检查**：英文与中文 README 一致，更新翻译一致性记录；运行目标文件相关 lint/文档配对检查与 `git diff --check`。
7. **范围核查**：`git diff --name-only` 仅包含已允许范围；不执行 profile 安装、服务重启、发布或切换。

## 失败处理

测试失败时记录受影响验收项、实际命令与退出码、预期/实际结果、脱敏错误和日志引用；同一命令连续失败两次后停止原样重试。若发现需要改动本计划外文件或接触 profile/运行时，先停止并向用户说明。

## 当前执行证据（2026-12-03）

- 已完成：`runProfilePnpm` 仅针对存在 `pnpm-workspace.yaml` 的 profile 中 `add` / `remove` 操作追加 `--workspace-root`，并识别 `-w`、`--workspace-root` 与 `--workspace-root=true`；其他命令不变。
- 已完成：operations 新增 workspace install/remove、无 workspace、显式 flag 去重及 install/view/update 边界测试。
- 已完成：README 英中配对增加相同范围描述，`README.i18n.yaml` 已经配对工具更新。
- 通过：`corepack pnpm exec vitest run packages/boot/plugin-manager/tests/operations.spec.ts`（92 tests passed）。
- 通过：`corepack pnpm exec vitest run packages/boot/plugin-manager/tests/manager.spec.ts`（185 tests passed）。
- 通过：`corepack pnpm exec oxlint packages/boot/plugin-manager/src/operations.ts packages/boot/plugin-manager/tests/operations.spec.ts packages/boot/plugin-manager/tests/manager.spec.ts`（0 warnings/errors）。
- 通过：`corepack pnpm exec tsc -b packages/boot/plugin-manager/tsconfig.json --pretty false`（退出码 0，无诊断）。
- 通过：`corepack pnpm run verify-translation-pairing packages/boot/plugin-manager/README.md`（1 named pair consistent）；`git diff --check`。
- 初次验证纠正：管理器测试会 spy/mock `runProfilePnpm`，其 argv 断言属于调用参数合同，并不应包含实现内部注入的 flag；所有这类测试改动已撤回，最终 manager 测试全绿。曾有一项新操作测试错误检查了 registry lookup 的第一调用；改为断言最后的安装调用后通过。
- 最终改动范围检查：`git diff --name-only` 仅有 operations 实现、operations 测试、README 英文/中文及配对记录；manager 测试最终无 diff。`git diff --check` 通过。
- 独立审查通过（第 1 轮）：用户批准 Magpie `group/cheap-first` 路由的全新上下文只读 Reviewer；Reviewer 未发现 blocker/major，核实实现边界、调用方时序、测试 fixture 和文档范围，并独立复跑 operations 92/92、manager 185/185、oxlint、`git diff --check` 与 README 配对检查。底层观察模型未知，不能证明厂商层独立；原始审查输出及记录保存在用户私有审查状态目录。
- 非阻断意见保留：README 的“package installation”可能让人联想到 `pnpm install`，但实现仅更改 `add`/`remove`；可在后续文案维护时精确写成 `pnpm add`/`pnpm remove`。可再加 workspace + registry 组合参数断言；兼容性拒绝/失败恢复未在带 workspace 的 manager E2E 流程覆盖。Reviewer 判定风险低，本次不扩展测试/代码范围。
- 覆盖缺口：没有真实 pnpm 安装端到端测试；`pnpm update` 在 workspace profile 的行为未验证且不在本任务范围。本任务没有联网安装连接器或重试用户运行 profile。
- 完成状态：代码与文档验收、独立审查均通过。用户确认后，变更已提交到任务分支；未推送、未合并、未发布，未改动活动 profile、安装目录或服务运行态。
