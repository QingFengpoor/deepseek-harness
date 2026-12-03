# Timeline 写入失败修复交接：profile 内 dsh-session 重复副本

整理于 2026-12-03 22:10（Asia/Shanghai）。接手会话 `session-42759d62-fcfd-4fdc-972f-cb7ecf906ae5`。
上游交接来源：`/home/qizhuo/Code/TB-collapse/.handoffs/2026-12-03-214103-288089-dsh-timeline.md`。

## 现象

DSH Web 宿主（0.2.3-alpha.3，运行构建 2026-12-03）的 Timeline 插件能读不能写：
`timeline_pull` / `timeline_read` 正常，`timeline_tree` / `timeline_tasks` / `timeline_reply` 全部抛
`TypeError: Receiver must be an instance of class Session`。本会话实测 `timeline_tree start` 同样失败，全 profile 受影响。

## 根因链（均已实测）

1. 宿主从安装目录加载 `@deepseek-ai/dsh-session`（`packages/core/session/lib/index.js`）。
2. Web profile 的 `@deepseek-ai/dsh-timeline` 是 registry 包，12-03 00:10 的一次安装（旧插件管理器，`pnpm add`
   未带 `--workspace-root`，该缺陷已于 82d7f0d489 修复并随 18:35 的切换上线）使用了 pnpm 隔离布局，
   且把 peer 依赖 `@deepseek-ai/dsh-session` 物化进了 `<profile>/node_modules/.pnpm/@deepseek-ai+dsh-session@...`。
3. 当前 profile 的 `pnpm-workspace.yaml`（`nodeLinker: hoisted`、`autoInstallPeers: false`）与
   `pnpm-lock.yaml`（`autoInstallPeers: false`，无 dsh-session 包条目）都是**正确**的；磁盘上的 `.pnpm`
   副本与指向它的 `node_modules/@deepseek-ai/dsh-timeline` 符号链接是陈旧残留，18:49 的 hoisted 重装没有清掉它们。
4. 运行时 `resolver.ts` 的 profile 层路由规则：profile 树内存在物理副本时**本地候选永远优先**（`routeScoped`），
   不像 linked 层那样读 peer 声明。于是 timeline 的 `import '@deepseek-ai/dsh-session'` 落到 profile 副本，
   而会话对象由宿主 `Session` 类创建；`appendPluginRecord` 经该类私有方法提交记录，跨类身份直接 TypeError。
5. 仓库既有设计（`.agents/notes/archived/architecture/2026-09-18-profile-plugin-host-runtime-instances.md`）：
   身份敏感宿主运行时必须以 peer+dev 声明、profile 用 `hoisted + autoInstallPeers: false` 安装，
   peer 不落盘，import 经 interception 层拿到安装目录唯一副本；并明确「已安装的 profile 会保留其副本，
   宿主侧改动无法修复」——受支持的修复就是让 profile 内的重复副本消失，而非放宽类校验。

## 修复与回归防护

 A. **环境修复（已执行）**：备份原 web profile `node_modules` 后，按 profile 自己的 lockfile 与设置重建；
    清除了陈旧 `.pnpm` 残留。重建后 `dsh-session` 在 profile 内不存在，timeline 的 peer import
    经 interception 解析到安装目录唯一副本。`@deepseek-ai/dsh-session` 在 profile 锁文件中没有任何普通依赖边
    （feishu 也不依赖它），hoisted 重装不会重新引入副本。
B. **回归钉板（本分支提交）**：`packages/experimental/timeline/tests/shared-host-runtimes.spec.ts`
   钉住 cordis / dsh-error / dsh-scope / dsh-session / dsh-tools 五个身份敏感运行时必须
   peer + 同版本 dev、绝不进入 dependencies（镜像 browser-use-runtime 的既有模式与归档笔记规则）。

## 隔离验证（全部使用运行构建的真实 resolver 与模块，副本 profile，不触碰运行中的宿主）

环境：`/tmp/dsh-timeline-verify/`；副本 profile 拷贝自真实 web profile（package.json / pnpm-workspace.yaml /
pnpm-lock.yaml / cordis.patch.yml / node_modules）；harness 安装生产同款 interception（`PluginPackages`），
挂载副本里的 timeline 包与安装树里的 agent-loop testkit，走真实工具调用。

复现（broken 副本，保持陈旧 `.pnpm` 副本）：

```
node verify.mjs --expect broken --home /tmp/dsh-timeline-verify/broken/home --root .../broken/sessions
→ plugin dsh-session routes to: <profile>/.pnpm/@deepseek-ai+dsh-timeline@.../node_modules/@deepseek-ai/dsh-session
→ host.Session !== plugin.Session
→ append probe: TypeError: Receiver must be an instance of class Session（栈落在插件副本的 commitPluginRecord）
→ 脚本化 timeline_tree/timeline_tasks 流程 0 棵树可读；重载后同样为空。5/5 checks passed（按故障预期）
```

修复（fixed 副本，`rm -rf node_modules && corepack pnpm install --prefer-offline`）：

```
→ dsh-session 副本数：0；@deepseek-ai/dsh-timeline 为真实目录
→ plugin dsh-session routes to: <install>/packages/context/agent-instructions/node_modules/@deepseek-ai/dsh-session
  （realpath 即安装目录 packages/core/session）
→ host.Session === plugin.Session
→ append probe: ok
→ 工具流：创建「隔离验证树」，新增 check-save/check-reload，check-save 更新为 done
→ ctx.fiber.dispose() 后新 Context 重载会话：两棵树、任务与更新状态全部读回
→ 7/7 checks passed
```

补充探针：history.spec 的失败序列（`done:[1,2]` 更新）在 fixed 副本中 `isError:false`、进度 0.5，
证明该行为在运行构建中正常，worktree 全量测试的失败不是另一处真实缺陷。

证据文件（本目录 `evidence/timeline-dsh-session-identity/`）：`verify.mjs`、`broken.log`、`fixed.log`、
`fixed-install.log`、`history-probe.log`、`real-profile-rebuild.log`、`real-profile-fixed.log`。

## 已执行的真实 profile 修复（2026-12-03 22:12）

1. 已备份真实 profile 的 `node_modules`（约 84 MB）到
   `~/.dsh-multiroot/profiles/web/node_modules.backup-20261203`。
2. 已在 web profile 执行 `rm -rf node_modules && corepack pnpm install --prefer-offline`，退出码 0，约 605 ms。
   注意不要使用 `--frozen-lockfile`：包清单的 `link:` 绝对写法与锁文件相对写法会被 pnpm 误判不一致。
3. 已核对：`find node_modules -maxdepth 6 -type d -name dsh-session -path '*@deepseek-ai*'` 为空；
   `node_modules/@deepseek-ai/dsh-timeline` 是真实目录；`pnpm ls --depth 0` 列出 16 个依赖；lockfile 无变化；
   `skipping profile bundle` 计数为 0。
4. 已对真实 profile 执行真实 resolver + Timeline 工具流的隔离验证，7/7 通过（详见 `real-profile-fixed.log`）。

## 剩余步骤（由集成者协调）

1. 重启宿主（`dsh-web-restart`，先 `--check-active`；有活跃会话按排队规则处理，不 `--force`）。用户明确要求重启交集成者协调。
   当前运行进程仍缓存旧模块，重启前 Timeline 写入仍会失败。
2. 重启后本会话验证 `timeline_tree` / `timeline_tasks` 可用；原会话按既有证据回填
   （`v2plan` 已批准实施、`v2` 已交付 1.1.7 并核对日常安装包与隔离实测包一致；初版独立审查与验收未闭合项保留原状态）。
3. 桌面仓库 troubleshooting 文档及索引已提交于隔离 worktree `task/timeline-profile-doc`
   （提交 `8979cb6051638c7a2dfcc881d1d9eab388235203`），待集成者按部署线流程合入。

## 重启后验收（2026-12-03 22:33，集成者执行重启后）

- 集成者独立核查：`server.log` 中该 `TypeError` 为 0 次；profile 内 `dsh-session` 包目录为 0；
  timeline 从 profile 根解析到真实目录；备份仍在。
- 本会话实测：`timeline_tree start` 建树成功（`tree-b51f3c91cc800eb8`）；`timeline_tasks` 新增 3 个任务并
  将 `verify-write` 更新为 done（进度 1/3）；`timeline_pull` 读回与写入一致。**写入链路恢复，验收通过。**
- 原会话 `session-c735a3f9-ee58-4b32-a4cf-71bc38f19768` 的复测与状态回填由集成者单独通知，待其回报。
- 备份 `node_modules.backup-20261203` 保留到两侧复测通过后再清理。

## 边界与未覆盖

- 未修改运行构建或任何会话数据库；真实 profile 的 node_modules 已按授权重建，宿主重启由集成者于 22:32 执行，
  未切换运行时、未构建发布版本。
- worktree 中 timeline 全量测试存在 136/399 既有失败（`ctx.timeline` 未注册、工具 isError 等），
  经 `git stash -u` 归因与本改动无关，属 fresh worktree 环境条件（缺 build:artifacts 生成物等）；
  本分支新增测试单独运行通过。`tsc -b packages/experimental/timeline` 在无关的
  `ui-plugin-manager` 客户端文件上报缺生成类型，同属该环境条件。
- 副本 profile 中部分 `link:` 插件因相对符号链接在 /tmp 下悬空被跳过（broken 副本 11 个）；
  fixed 副本重建后 21 个 bundle 全部解析。该差异不影响 dsh-session 路由断言（timeline 是 profile 树内包）。
- 其他 profile（desktop/headless/superagent）未发现 dsh-session 副本，无需处理；
  `desktop` profile 无 node_modules。
- 复发预防：插件管理器 workspace-root 缺陷已随运行构建修复；本分支钉板测试防住「把 identity 运行时
  写回 dependencies」的回归；若其他插件以 dependencies 引入身份敏感包，仍会重新制造副本
  （归档笔记记录的同类风险，超出本次范围）。
