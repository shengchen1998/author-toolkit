# Author Toolkit 中文快速上手

Author Toolkit 3.2.0 提供增量小说创作, 四个小说修订策略和六个独立写作技能. 创作与修订共享
同一项目证据模型, 可用于支持技能的编码代理宿主. 每个第一方技能都在 `SKILL.md` 声明该工具包版本;
vendored 技能保留自己的独立版本. 完整说明见 [英文 README](README.md),
共享用语见 [受控术语表](references/terminology.md).

## 包含的 16 个技能

用户入口:

| 技能 | 用途 |
| --- | --- |
| `ask-author` | 读取项目状态, 引导作者选择合适的用户入口或独立技能. |
| `setup-author-toolkit` | 登记写作项目并初始化创作与修订共用的共享项目状态. |
| `write-fiction` | 从已达到当前草稿修订收敛的全稿基准范围开始新的可审阅创作批次, 或续跑其活动批次. |
| `revise-fiction` | 从已达到当前草稿修订收敛的全稿基准范围开始全书修订, 再通过故事圣经, 宏观结构, 完整人物弧线和全书终审执行. |
| `revise-draft` | 面向当前正文稿件, 通过草稿基线, 局部叙事诊断和目标范围的当前范围复核进行修订. |
| `revise-increment` | 在增量创作后复用未变章节的可复用证据, 修订新增或受影响章节并完成全目标范围的当前范围复核. |
| `revise-request` | 从已达到当前草稿修订收敛的全稿基准范围处理存量内容修订请求, 默认只复核请求改动与影响范围, 可选全稿复核. |

`write-fiction`, `revise-fiction`, `revise-draft`, `revise-increment` 与 `revise-request` 都必须先运行同一个
`setup-author-toolkit`. setup 不接受工作流名称或操作参数. setup 和 `ask-author` 会展示入口, 由你启动所选策略.

共享编排技能为 `author-project`, `author-handoff`, `author-review`. 它们支撑上述用户入口,
不是独立的用户工作流. 六个独立技能为 `fiction-workshop`, `character-archetypes`,
`story-structure`, `narrative-nonfiction`, `prose-mechanics`, `avoid-ai-writing`.
合计 16 个技能.

## 什么时候需要你决定

你决定故事怎么写。授权范围内的分析、校验、报告、证据重建和计划起草由 agent 自动完成。保存进度或记录你的决定后，同一轮就接着做。

从项目设置、选择入口到创作、修订、复核和交接，第一方技能默认用你的语言，只说你理解结果、作决定或采取行动需要的信息。进度有值得说的新变化才提。无需你处理时，说明结果和重要缺口就结束；需要你决定时，最后一句是当前问题或选项，后面不附队列或工具调用摘要。

共享项目会完整记录校验结果、范围、版本、批准、备份、执行回执、覆盖情况、证据和会话。你可以随时索取技术细节。遇到需要你处理的问题，agent 会主动说明影响和处理办法。

例如, 在 `revise-draft` 确认 `scope-1` 后, agent 完成 `intake`, 核对并保存 `draft-baseline`,
运行 `diagnostics`. 条件满足就直接进入 `characters` 和 `revision-plan`, 无需你在报告后选择继续、跳过或交接.
你可以指定在哪一步结束, 也可以随时暂停或收窄范围.

涉及创作取舍或冲突、具体正文修改候选、首次范围确认或范围变更等需要你决定的事项时, agent 才会提问.
例如, agent 可以指出结局缺少铺垫、拟出几种方案; 是否让主角付出代价来换取这个结局, 由你决定.

四个修订策略都会在[接受选项](#接受候选意味着什么)里说清楚：**明确接受具体候选后，合并检查通过就直接写入**。你可以要求写入前看最终文本或写入后再核对范围。

参见[五个策略的流程图](docs/five-entry-flows.png)和[共享作者决定循环](skills/revise-fiction/references/state-and-findings.md#author-decision-loop).

## 安装

### 项目级或用户级安装

通用安装器需要 Node.js >= 22.20. 默认安装到当前项目, 按提示选择宿主:

```bash
npx skills@latest add shengchen1998/author-toolkit
```

在命令末尾添加 `-g` 可安装到用户级目录:

```bash
npx skills@latest add shengchen1998/author-toolkit -g
```

使用宿主文档指定的项目级或用户级技能位置. 通过宿主的技能命令或技能选择器,
以准确且不带命名空间的注册技能名启动用户入口.

setup 技能在 `setup-author-toolkit/scripts/` 下提供自包含的安装检查, 有界根目录盘点, 入口文件安装, 新项目脚手架, 现有项目初始化, 预检, manifest 投影, 待处理操作写入, 报告脚手架, 校验, 状态, 项目导航, 发现项状态, 正文写入, 行内字符区间, 术语分节和 Markdown 分节读取 CLI, 包括运行依赖.
共享工作流直接解析该技能的安装目录, 无需仓库检出, 也无需在写作项目中运行 `npm install`.

运行 `node <setup-skill-root>/scripts/inspect-root.mjs --project-root <root> --json` 盘点新项目.
它返回入口文件和默认组件类型, 至多 12 个候选稿件路径及省略计数, 以及历史目录的递归普通文件计数,
不返回历史产物路径. 它不跟随符号链接, 默认不读取文件内容, 也不写入任何内容.
作者未提供语言时可添加 `--language-sample`: 仅当一个未被省略的候选存在时,
CLI 才读取其根目录文件或按字典序排列的首个直接稿件文件, 严格按 UTF-8 解码且最多返回
300 个 Unicode 码点, 不读取整篇稿件. 候选不唯一或无稿件文件时不返回样本;
无效 UTF-8 返回带文件路径的明确错误. 中文样本明确为简体或繁体时分别使用 `zh-Hans` 或 `zh-Hant`;
只能确认中文而无法确定单一字形时使用 `zh`. setup 不仅凭样本推断 `zh-CN` 等地区标签;
多语言混合或其他无法判断的文本使用 `und`.
已有 v3.1 项目使用 `initialize.mjs`, 不重复根目录盘点.

运行 `node <setup-skill-root>/scripts/scaffold-project.mjs --project-root <root> --language <tag> --json`
执行 setup 唯一的新项目脚手架实现. CLI 自动解析同级 `author-project` 模板;
非标准安装可用 `--author-project-root` 覆盖其位置. 可选标题和路径参数登记选定的元数据与位置, 省略项沿用模板默认值.
CLI 仅创建缺失目录和骨架文件, 保留已有正文与骨架内容, 拒绝已有 manifest, 为 manifest 和新 tracker 使用同一时间戳,
并在成功前完整校验项目. 语言检测仍是执行该命令前的 setup 步骤; 检测或直接提供的语言会直接登记, 并在最终设置报告中说明.

运行 `node <setup-skill-root>/scripts/doctor.mjs` 可获得有界安装摘要和失败路径.
它按 `assets/payload-manifest.json` 核对技能的普通载荷文件, 包括 CLI 内部模块.
添加 `--require-sibling author-project` 可核对 setup 所需的该兄弟技能的 7 个普通文件;
setup 在进入任一项目分支前执行此检查. 重复 `--require-sibling NAME` 还可核对策略声明的
`revise-fiction` 和 `revise-draft` 启动文件. 添加 `--project-root <root>` 可同时核对写作项目的
`AGENTS.md` 和相对符号链接 `CLAUDE.md -> AGENTS.md`; 项目状态校验仍是独立检查.
文本和 JSON 输出分别列出安装载荷、必需兄弟技能与可修复项目入口的失败, 并明确显示退出原因.
doctor 的 JSON 以 `version` 返回工具包发布版本, 以 `payload_digest` 返回规范化载荷清单的 SHA-256 标识;
`check` 和 preflight 分别以 `payload.version` 和 `payload.payload_digest` 返回.
载荷摘要不随 manifest 格式化和文件顺序变化, 用于识别载荷快照; 它不替代校验, 不证明快照是上游最新版本, 也不核对兄弟技能内容.

运行 `node <setup-skill-root>/scripts/install-entry-files.mjs --project-root <root> --json`,
在载荷检查通过后修复两个项目代理入口文件.
命令先检查两个目标再写入, 保留正确文件, 并原子替换其他普通文件或符号链接.
这两个目标是目录或特殊文件时不写入任何内容.

同一命令也会处理 `START_HERE.md`，结果见 `start_here.status`。

| 状态 | 处理结果 |
| --- | --- |
| `created` | 路径缺失，已用安装模板创建导航文件。 |
| `unchanged` | 文件与当前安装模板一致，未重写。 |
| `replaced` | 普通文件只有一个硬链接，且按原始字节计算的 SHA-256 与已知旧版模板一致，已原子替换为当前模板。 |
| `preserved` | 原样保留了自定义或无法识别的内容、符号链接、有多个硬链接的文件、目录及其他类型的路径。 |

遇到 `preserved` 时，setup 会提示已保留原导航，当前指引见 `AGENTS.md#routing`。
如果自定义导航仍指向 `AGENTS.md#run-creation-or-revision-from-shared-state`，可只将该链接目标改为 `AGENTS.md#routing`。
后续的 `check --diagnose` 会核对安装载荷和两个代理入口文件，无需再次运行 doctor。
该检查不要求 `START_HERE.md` 存在或与模板一致。

运行 `node <setup-skill-root>/scripts/initialize.mjs --project-root <root> --json` 执行现有项目唯一的初始化实现.
它会重建缺失的注册目录, 仅在缺失时创建备份索引, 并返回有界投影、注册路径、当前范围、待处理操作、备份索引状态和校验结果.
现有路径和历史记录保持不变; 应为目录的路径若是文件则保留该文件并报告校验失败.
schema 有效但后续状态校验失败时返回 `recorded_unverified` 投影和备份索引诊断, 无需临时解析 manifest, 并退出 3.
该独立状态允许 setup 继续修复入口文件, 同时保留项目校验失败. 不支持或 schema 无效的 manifest 不会触发创建并退出 1; 参数错误退出 2.
初始化不替代 preflight 或后续严格执行门禁.

运行 `node <setup-skill-root>/scripts/preflight.mjs --project-root <root>` 可一次完成载荷和入口文件检查,
项目校验及普通状态汇总; 它复用相同的库实现并输出有界摘要.
`Payload failures` 仅统计安装载荷失败; `Entry files: pass` 独立确认两个入口文件均通过.
入口不匹配不阻断项目检查, 但使命令退出 1 并禁止生成导航缓存. 请求的同级技能文件缺失也会使安装失败,
使命令退出 1 并禁止生成导航缓存.
`Installation`、`Project state`、`Strategy gate` 三项独立状态也位于 JSON 的 `setup` 对象中,
避免将证据失败误报为工具包安装不完整; 五个策略入口始终假定已安装, CLI 不检查宿主可见性.
文本以 `Blocking error` 标注载荷、入口文件和项目校验错误, 以 `Non-blocking unverified approvals` 区分普通执行状态.
只有显式严格执行门禁才使未核对批准导致命令失败.
默认选择当前范围. 仅在执行门禁场景添加
`--require-execution` 和显式 `--scope-id`; 仅在只读检查通过后需要刷新导航缓存时添加 `--digest`.
preflight 还以只读方式检查缓存; 旧版或字段不完整的缓存, 生成时间早于 manifest `created_at` 或 `updated_at` 的缓存,
scope/pending 字段与当前 manifest 不一致的缓存, 以及项目校验或请求的严格门禁失败后的缓存,
均标记为 stale, 且隐藏而非复述其中记录的下一操作.
文本摘要按 operation 聚合未核对批准, 显示数量与首末批准 ID; 首末端点不代表 ID 连续.
状态门禁优先使用文本摘要; 需要结构化结果时添加 `--json`,
仅在需要完整失败检查或逐项未核对批准时添加 `--details`.
JSON 默认同样使用按 operation 聚合的批准摘要和有界失败诊断;
添加 `--details` 可获取完整失败检查和逐项未核对批准.
需要一条命令完成所选证据校验和严格执行门禁时, 改用 `--full`. 未显式指定范围时选择当前范围,
执行严格门禁, 并校验复核决定摘要, 覆盖索引及其单元, 按 stage/audit 选择的最新不可变报告,
覆盖索引和最新复核任务引用的报告, 每个复核模式和视角的最新复核任务, 以及新读者状态.
项目, 证据或执行检查失败都会返回同一个非零退出状态.
复核任务从 `.author-toolkit/reviews/` 和登记的 sessions 路径发现; 新读者状态以任务记录的路径为准.
检查当前范围时, 若所选报告或覆盖索引中的覆盖单元记录的正文稿件 SHA-256 与当前范围不符,
`--full` 还会列出涉及的操作 (JSON 字段 `evidence.input_mismatches`). 这些提示不阻塞校验.
`--full` 不写入文件, 不刷新缓存, 不能与 `--digest` 组合.
它验证产物及其引用, 不推断证据是否当前有效, 语义复用条件, 操作完成或当前草稿修订收敛;
这些仍由当前策略按门禁评估. 复核决定摘要或覆盖索引不存在, 以及所选范围没有复核任务时,
结果标为非阻塞 `not_applicable`, 不输出阻塞错误. 已存在但无效的产物, 引用所指向的缺失产物,
以及没有任何不可变证据报告的范围仍然失败. 检查不会为通过校验而生成缺失产物.

`revise-draft` 的[按需阅读路线](docs/architecture.md#evidence-and-navigation-helpers)覆盖人物与连续性审计、修订计划、章节候选、会话恢复及写后复核。
若阅读路线输出被截断，在 `markdown-sections.mjs --route NAME` 后加 `--part list` 查看来源，再用 `--part N` 补读缺失的部分。核对首尾编号和截断提示后再继续。
写入核验通过且范围已确认后，先用执行回执和差异列表定位变更，再用
`coverage-index.mjs --manifest FILE --inspect OPERATION --audit NAME --json` 核对已登记的覆盖单元。
逐一核对 `usable` 中每个单元的 `paths` 和 `subchecks` 是否满足本轮要求。即使差异列表为空，也要复核受影响的正文和依赖。

`node <setup-skill-root>/scripts/check.mjs` 是参数和退出状态相同的稳定本地检查入口,
直接复用 preflight, 不重复实现 doctor, 项目校验或严格执行门禁.
初始化和入口文件修复后，setup 通过 `setup-report.mjs` 捕获一次 `check.mjs --project-root <root> --diagnose --json --summary`，完成安装与项目状态核验。检查成功时按操作汇总失效发现项，保留总数和所选范围内受阻的待处理操作。省略 `--summary` 可查看逐项明细。检查失败时保留原有诊断。严格执行门禁仍是独立检查。
仅当该检查报告缓存可复用时, setup 才读取 `PROJECT_STATE.md`. 完整的 setup 报告包含所有非可复用的导航缓存状态;
首次成功 `--digest` 刷新前缓存不存在属于正常情况, 不导致安装或 preflight 失败.
缓存 absent、stale 或未检查时, 使用有界的命令结果而不读取缓存.
`setup-report.mjs begin --project-root <root>` 只检查 manifest 是否存在, 返回 `new` 或 `existing` 项目分支及
`setup-report` 术语预设名称而不加载其内容, 并在写作项目之外创建私有临时存储. 最终报告渲染阶段并行读取该术语预设、
渲染报告和策略命令表. setup 的 `capture` 子命令只启动所选的同级
doctor、初始化或脚手架、入口文件或 check CLI, 自动添加 `--json`, 并保留其输出与退出状态.
`render` 将这四份捕获结果合成确定性的四段 setup 报告, 不重复检查项目, 随后删除临时存储;
提前停止时由 `cleanup` 清理。setup 将完整报告作为内部证据，按要求原样展示。agent 根据结果判断适用入口和前提。
校验失败后添加 `--diagnose` 且不带 `--digest`, 可在一次只读结果中获得标记为 `recorded_unverified` 的有界投影和备份索引冲突字段.
文本最多显示 12 个范围路径及其记录哈希, JSON 投影保留全部范围文件.
所列哈希为记录值; `scope` 检查通过时, 单独的当前哈希结果确认多少个现行文件与记录一致.
命令仍退出 1, 且不修复状态.
诊断已经解释的冲突无需再运行 `check-index`.

运行 `read.mjs --project-root <root>` 获取有界 manifest 投影; 通过 `set-pending.mjs --help`
查看待处理操作写入参数, 通过 `record-scope.mjs --help` 查看范围提议记录和精确记录确认参数.
校验失败时默认只返回失败检查, 每项最多 12 条错误和按 operation 聚合的未核对批准摘要;
添加 `--details` 可获取完整失败检查和批准明细. 备份索引不一致时运行
`writes.mjs check-index --manifest <manifest> --explain` 进行只读备份索引检查,
报告准确记录位置及备份与批准身份差异, 不迁移历史记录或选择修复值.
备份引用计划或其他非写入批准时, 诊断会指出该类别并要求核对是否缺少独立的
`edit` 批准, 不推测历史批准值.

更新需要手动执行:

```bash
npx skills check
npx skills update
```

## 先 setup, 再选择创作或修订入口

通用技能安装后, 通过当前宿主的技能命令或技能选择器启动以下用户入口:

| Setup | 创作 | 全书修订 | 当前草稿修订 | 增量修订 | 请求修订 |
| --- | --- | --- | --- | --- | --- |
| `setup-author-toolkit` | `write-fiction` | `revise-fiction` | `revise-draft` | `revise-increment` | `revise-request` |

`ask-author` 使用相同方式启动。只查状态时，给出结果就结束；询问下一步时，只展示适用入口。如果你的消息中写出了技能命令，setup 展示入口时会沿用相同的命令语法，否则显示注册技能名。

五个策略都是用户入口. setup 始终假定五个策略入口已安装, 不检查也不要求作者确认宿主可见性.

快速流程:

1. 确认写作项目目录. 其中可以有 Markdown 或纯文本稿件, 也可以是新小说的目标目录.
2. 调用 `setup-author-toolkit`, 提供路径, 仅在登记信息需要你选择时答复. setup 会直接登记自动检测或明确提供的语言,
   在完整报告中列出 BCP 47 语言标签, 无需单独确认语言. 登记会保留原稿路径.
   共享契约保留在 setup 技能安装目录的 `assets/references/` 中并由运行时直接读取, 不部署到写作项目.
   每次 setup 都会用安装模板覆盖项目根目录的 `AGENTS.md`, 并将普通文件或已有符号链接
   `CLAUDE.md` 替换为指向 `AGENTS.md` 的相对符号链接; 模板说明语言、显式入口路由、作者决定和稿件安全约束,
   详细策略路由由 `ask-author` 承担, 操作细节留在安装的技能与 references 中. 对已有项目, manifest schema
   检查接受 v3.1 后即修复入口文件, 即使后续项目状态校验失败也不例外; setup 随后报告项目状态阻塞, 不修复正文或历史记录.
   这两个文件中的自定义内容不会保留.
   setup 会创建缺失的 `START_HERE.md`，自动更新未经改动的已知旧版模板，保留自定义导航。
   对新项目, 脚手架 CLI 的内置校验先在入口文件安装前检查新状态; 最终诊断检查随后重新校验项目状态,
   并一并检查安装和状态结果. 不指定工作流或操作参数. 工具包更新后, 已有 v3.1 项目直接使用更新后的安装契约, 无需再次部署.
   要更新项目根目录的入口和导航文件，请再次运行 `setup-author-toolkit`。
   初始 `author-project` 读取, 校验和状态调用会将缺失的安装契约或脚本报告为工具包安装不完整,
   不依赖项目内的共享引用副本. 已有项目使用安装的初始化 CLI 和有界检查参考, 不加载备份,
   恢复和创作提交规则。setup 默认简短说明结果和适用入口。遇到阻塞时，说明影响和处理办法。
   完整报告分别汇总安装载荷、项目入口文件、稿件范围、执行证据，区分安装通过与需要证据的操作被阻塞。
3. setup 验证共享 manifest 后, 根据目标选择 `write-fiction`, `revise-fiction`,
   `revise-draft`, `revise-increment` 或 `revise-request`. 新的创作批次, 新的全书修订和请求修订都要求
   全稿基准范围已达到当前草稿修订收敛; 增量修订要求前一范围已达到该状态. 尚未达到时先运行
   `revise-draft`; 创作或导入扩大范围时先运行 `revise-increment`. 没有正文的新项目先使用独立
   `fiction-workshop` 起草, 不把共享 `write-fiction` 当作空项目入口. 增量修订复用未变章节的可复用证据,
   处理新增或受影响章节并恢复目标范围的当前草稿修订收敛. 请求修订默认只复核改动及影响范围,
   只有明确选择全稿复核时才重新验证全稿目标范围的当前草稿修订收敛. 需要时由所选策略建立并确认初始目标范围.
4. 在作者门禁审阅证据和提案. agent 默认每次只提出一个待决项, 让你先讨论证据和备选方案再作决定.
   有多个发现项时, 你可以按 ID 一次答复多项. 到达稳定操作门禁时, 可以暂停、要求交接或明确收窄请求修订轮次并记录缺口.
   具体修改提案同样默认逐项审阅。你也可以要求批量审阅，每一项都能单独决定，支持部分接受和拆分批次。
   例如，“请在同一版正文上给我看三处相互独立的修改，我按编号逐项决定，只合并我接受的部分。”
   agent 会对接受的修改做合并语境检查，通过后一次写入，再刷新受影响的证据。
   展示每条具体修改提案及按意见重写后的候选文本前, 先逐项完成上下文适配检查: 阅读完整局部场景及必要历史,
   核对指代和连续性, 人物与物品的熟悉程度和既往接触, 词语与动作重复, 语体与搭配, 请求意图及伏笔/揭示依赖,
   并将准确候选文本放回连续正文复读。这项编辑判断不会扩大修改或复核范围。
   中文行文编辑还会核对新措辞暗含的动作、人物关系和交际场合。已有动作足以传意时，也会试删概括，比较前后效果。
   即使只为消除重复，也会检查改句是否改变了人物欲望的性质或强度，把意愿写成决定，或把主动选择写成被动反应。
   如果新增的动机只是说得通，原文和你的决定都没有给出依据，agent 会保留原有的含糊之处。

### 从发现项到修订计划

四个修订策略都会把授权范围内有当前证据支持、与任务相关的全部 `open` 发现项自动纳入 `revision-plan`,
包括适用的 `structure`、`diagnostics` 和 `characters` 发现项. agent 保留发现项 ID 和已有决定.
在已确认的范围和授权任务内, agent 自行选择文件、安排批次并直接采用计划, 同一轮展示第一条可审阅的改写候选.
旧会话若停在计划审批处, 恢复时核对计划后也按此执行. 如果你只要求制定计划, 交付计划即结束.

采用、复用计划或将它交给意图与一致性复核前，agent 会核对计划 ID 与文件名、已确认范围内正文稿件的顺序和版本、所用基线的当前版本，并逐批核对已登记的批准、备份和执行回执。复用旧格式或自定义计划时，agent 保留原件，依据核实后的证据重新生成并验证新版。计划本身不授予写入权限。

纳入计划的未决发现项保持 `open`. 仅拒绝一种措辞不会自动否定对应发现项.

### 接受候选意味着什么

在 `chapter-revision`、`prose` 和 `ai-cleanup` 中，接受选项会在你决定前说清楚：明确接受具体候选即有条件地授权写入。你能看出改哪里、怎么改。agent 在内部准确记录操作、范围、路径、动作和输入版本，需要区分同名章节或说明风险时会主动给出相关细节。

agent 在各环节保留推断标记，核对你的纠正。候选新增推测的动机、改变人物行动的原因，或你刚纠正过动机时，agent 会在展示前做[只读复核](skills/revise-fiction/references/state-and-findings.md#revision-write-gate)，有独立上下文就用它复核，否则自行复查。

对候选关联的每个发现项，agent 按 ID 读取当前报告中的 `issue`，用你的语言说明问题和影响。改法直观时省去单列建议。批量审阅的每一项、恢复会话或根据反馈重提的候选都按同样的顺序展示。以[《潮汐声音馆》](examples/fiction-revision-zh/reports/structure/2026-01-17_structure.md)为例：

> **C1 · 第二章：韩松离开时（STRUCT-003）**
>
> 一停电，老柯就带着钥匙来了，还知道怎么启动发电机。前面没提他会来，也没说一把钥匙能开两个柜子，读者会觉得全靠巧合解了围。
>
> **原文**：韩松带着没有签字的清单离开了。
>
> **改稿**：韩松收起没签字的清单，出门时回头问了一句：“老柯正往这儿送 C-7 呢。档案柜的钥匙，怎么列在电气设备底下？”
>
> 前面林涛问过钥匙编号，这里接上了那条线。钥匙还能开哪个柜子，仍留给老柯揭晓。救场有了来由，代价是读者可能提前猜到。
>
> **接受 C1，检查通过后直接写入 / 按反馈修改 / 拒绝或推迟**

插入、改写或合并成新方案时都会分配新编号。即使拒绝了 C5，下一条也从 C6 开始。agent 在会话记录中保存原文、改文和版本，批准时逐项引用已接受的候选。旧编号有歧义时，写入前会请你核对具体改法。如果你选中了已被替换的版本，agent 会对照两版，只有与先前反馈的冲突尚未解决时才会请你确认。

逐字替换时，`prepare-edit-batch.mjs --preview` 会核对原文件版本，只读展示每处改动及其上下文。预览可直接使用候选 JSON，其中的 `scope_id` 必须与 `--scope-id` 一致。你做出决定后，`--output` 按会话记录路径和候选编号提取你接受的改动，把合并后的文本放在临时文件中供复读。

预览加 `--repetitions` 可列出最多三处与改动相交的重复短语。对照两段预览中的出现次数，能看出哪些重复原本就有。是否有意反复、动作是否连贯，仍由 agent 结合场景判断。找不到原文时，预览可能提示相差一个字的位置。两种模式都要求原文精确且唯一匹配。

例如, 三条候选中你接受了两条, agent 就只把这两条放回正文做合并替换复读. 一条都没接受时, 只记录结果, 不写入.

合并后上下文适配检查通过、没有冲突、输入版本一致且在授权内时, agent 根据你的决定直接记录准确的 `edit` 批准,
仅覆盖已接受的修改, 不再重复询问。随后备份、核对哈希、写入并验证。你要求暂停就停下；要求写前复查时，agent 会先展示合并后的正文，等你明确批准再写。
出现冲突、选择不清、创作意图或边界变化时，agent 会请你决定。措辞、目标、动作或版本有变化，须重新取得明确接受。旧会话里只选了文本却未授权写入的，仍需你批准。

如果只修改同一已确认范围内的现有正文, 且每处版本变化都与获批输出相符, 验证通过后自动更新对应文件版本.
首次范围以及成员、阅读顺序或排除项的变更仍由你确认. 出现意外变化时暂停依赖工作.
写入故事圣经须单独取得 `story-bible` 操作的 `edit` 批准. 创作批次验收、恢复和独立技能各有自己的授权要求.

### `write-fiction`: 增量创作快速路径

每个新创作批次都从已达到当前草稿修订收敛的全稿基准范围开始. 入口用基准范围 ID 运行 strict
execution 检查, 并核对发现项, 覆盖度, 范围和输入版本; 已记录的状态声明不能替代核验. 范围已增长时
先转 `revise-increment`, 其他缺口先转 `revise-draft`. 活动批次续跑时, 已验证基准范围作为历史证据,
批次自身获批修改和发布不会重开准入门; 下一新批次必须重新满足准入条件.

创作操作包括:

1. `creation-baseline`: 建立最低限度的创作意图基础和创作状态. 后续情节, 总篇幅,
   人物结局和全书结局可以保持未知.
2. `writing-plan`: 默认一次规划一章, 选择有版本的上下文, 记录准确目标路径和文件动作.
3. `chapter-creation`: 通过 `fiction-workshop` 将 AI 草稿写入 staging, 或暂存作者提供的文本.
4. `chapter-review`: 检查计划执行, 章节衔接和连续性, 由作者验收或拒绝完整创作批次.
5. `creation-commit`: 发布已验收创作批次, 更新故事状态和发布范围, 保存恢复记录.
6. `creation-import`: 协调作者在流程外新增, 修改, 删除或重排的正文文件.
7. `milestone-review`: 汇总作者选择的卷或故事阶段并执行请求的局部检查, 不将其称为全书终审.

重复循环为 `writing-plan` -> `chapter-creation` -> `chapter-review` -> `creation-commit`.
AI, 作者和混合创作使用相同门禁. 每本书只保留一个活动创作批次.

agent 根据已验收的正文及其版本自动重建可核实的章节记录和汇总, 并起草计划. 创作基础、意图冲突及外部导入由你确认.
暂存前必须同时批准章节计划和准确写入批次, 包括路径, 动作和输入版本. 获批后自动暂存并复核, 一次创作批次
验收覆盖确定的正文内容, 故事状态差异和有序发布范围; 正文与范围批准分别记录. 验收后
`creation-commit` 不再增加作者门禁. 发布本身不代表发布范围已达到当前草稿修订收敛;
需要达到该状态时继续运行 `revise-increment`. 下一新创作批次必须重新满足全稿基准范围准入门禁,
不能继承上一批次的准入资格.

### `revise-fiction`: 全书修订

每轮新全书修订都从已达到当前草稿修订收敛的全稿基准范围开始. 入口用基准范围 ID 运行 strict
execution 检查, 并核对发现项, 覆盖度, 范围和输入版本; 已记录的状态声明不能替代核验. 范围已增长时
先转 `revise-increment`, 其他缺口先转 `revise-draft`. 活动全书修订续跑时, 已验证基准范围作为历史证据,
本轮自身获批修改不会重开准入门; 新目标范围的当前草稿修订收敛判定仍运行 strict 检查.

九项操作依次为:

1. `intake`: 明确范围并使用已登记项目.
2. `story-bible`: 建立故事基础和稿件基线.
3. `structure`: 审查宏观结构.
4. `characters`: 审查完整人物弧线和连续性.
5. `revision-plan`: 按发现项和作者决定组织修订计划.
6. `chapter-revision`: 在备份后执行获批的章节修订.
7. `prose`: 进行句子层审查和获批修改.
8. `ai-cleanup`: 按作者要求检测或修改 AI 写作模式.
9. `final-review`: 以三个独立视角完成全书终审并报告发现项, 按需准备交接.

### `revise-draft`: 当前草稿修订

按首次执行顺序列出九项操作:

1. `intake`: 明确当前范围并使用同一个已登记项目.
2. `draft-baseline`: 记录现有稿件, 输入版本和目标范围. 允许未完本, 无大纲和无结局.
3. `diagnostics`: 诊断现有文本中的局部叙事问题, 不评价全书完成百分比, 也不把尚未写到的
   未来节拍报告为缺失. agent 记录结果, 默认将新增的 `DIAG` 发现项保留为 `open`,
   常规修订中直接进入 `characters`.
4. `characters`: 只审查目标范围内的人物弧线和连续性.
5. `revision-plan`: 根据发现项、请求和已有决定自动安排批次, 在约定范围内直接进入候选审阅.
6. `chapter-revision`: 你逐项审阅正文候选. agent 仅对[已接受的修改](#接受候选意味着什么)合并检查,
   记录 `edit` 批准, 备份、写入并验证.
7. `prose`: 进行句子层审查和获批修改.
8. `ai-cleanup`: 按作者要求检测或修改 AI 写作模式.
9. `current-scope-review`: 以三个独立视角复核目标范围, 全书不适用项记录为 `skipped`
   并说明范围理由.

首次范围确认前仅运行正文清单命令并拟议范围成员、阅读顺序、排除项和哈希; 正文内容阅读与语义
intake 字段在作者明确确认范围后开始。确认前你能看到包含哪些文件、阅读顺序和排除项。哈希保存在内部，按需提供或在区分版本时展示。首次范围的待处理操作和会话记录均使用操作 `intake`。

你确认范围后, `revise-draft` 会完成接收与盘点, 对照正文核实草稿基线并自动保存.
你无需逐条确认观察事实，也无需确认整份草稿基线或单独批准写入。默认在同一次调用中直接进入局部叙事诊断 (`diagnostics`)。你也可以明确要求只生成草稿基线或随时暂停。
校验失败时, 依赖草稿基线的工作会暂停.

草稿基线区分正文已写明的事实、推断和未知事项. 独立的来源保真复核会逐条核对观察事实的依据,
按稳定的 `O-NNN` ID 记录保留、修正或重新分类的结果. 移动后的条目在目标表的 `Moved assertion ID` 列保留原 ID.
agent 应用修正和移动后, 根据已确认的范围与正文版本校验结果. 正文修改经验证且版本更新已确认后,
agent 会按需自动刷新草稿基线, 再回到原请求的工作.

你授权 `revise-draft` 按默认流程修订时, agent 会在两种情况下依次回到 `diagnostics` → `characters`:

- **`current-scope-review` 后**, 如果仍需修订或上游覆盖缺失、失效, agent 会核对范围、按需刷新
  `draft-baseline`, 经过这两项审计后再进入 `revision-plan`. 复核和专项审计发现的相关 `open` 项,
  只要在范围内且有当前证据支持, 都会纳入计划, 并保留发现项 ID 和你的决定.
- **`chapter-revision` 发生结构性修改后**, agent 会在 `prose` 前复查这两项审计.
  章节仍有待改项就回到 `revision-plan`, 文本稳定后进入 `prose`.

两次修改之间，有当前证据支持的独立工作可以先继续。旧发现项只作线索，重新核实后才能据此修改。
需要某项复核结果才能继续时，先补齐该项证据，其余缺口记录在案。

每轮只[复用严格匹配的完整局部覆盖单元](#覆盖度与分块复核), 补做缺失或失效的检查, 重建受影响的综合报告.
其他修改也可能使证据失效. 修改后, agent 会补足受影响的覆盖, 复核最新正文, 再判断是否达到当前草稿修订收敛.
每轮都遵守相同的[写入规则](#接受候选意味着什么). 已完成的批次不会重复执行, 无法推进时会说明原因.

四个修订用户入口共用 `characters` 能力. 当前草稿, 增量与请求路径只要求当前弧线和连续性,
完整全书门禁要求更多人物弧线和全书连续性子检查. 当前草稿任务可以直接进入 `prose` 或
`ai-cleanup`. 只请求分析或复核时, 交付结果并说明缺口即结束. 要对 `revision-plan` 和 `chapter-revision` 作无修改跳过,
须记录理由, 所需证据齐全, 且没有相关的当前 `open` 发现项, 也没有待处理的已接受修改或明确请求的修改.
直接进入或收窄的请求修订轮次本身不代表已达到当前草稿修订收敛.
要达到这一状态, 每个当前发现项都须有作者决定, 且不能再有 `open` 项.

在共享 `prose` 操作中, 对稳定文本逐项串行执行选定的第 1-18 项审计. 无论是否有发现项, 每项完整覆盖的报告发布并登记后,
agent 都用返回的报告路径生成完整局部覆盖单元、累计登记并保存进度, 再进入下一项选定的审计或已授权操作.
输入变化须重新核对, 覆盖不完整或降级须处理, 修改候选遵循相同的[审阅和写入规则](#接受候选意味着什么).

### `revise-increment`: 增量创作后的修订

当前一范围已达到当前草稿修订收敛, 创作或导入新增或影响章节时使用此入口. 例如, 前五章已达到
当前草稿修订收敛后新增第六章, 需要为第六章及受影响的旧文本补齐证据, 不能把创作复核当作修订完成.

增量流程使用相同的九项当前草稿操作和共享项目状态:

1. agent 核验前一范围, 推导变化集合并提出工作集合. 由你确认目标范围和工作集合.
2. agent 更新全部目标范围的草稿基线, 对工作集合执行 `diagnostics` 和 `characters`.
   只有操作, 来源报告, 路径和 hash, 子检查及依赖全部匹配的未变完整局部覆盖单元才能复用.
   缺少可复用覆盖单元的旧章节须纳入工作集合, 超出授权范围时须先由你确认.
3. agent 自动起草 `revision-plan`, 在备份后只执行获批修改, 对稳定文本运行 `prose` 和 `ai-cleanup`,
   再组合目标范围的新操作覆盖度和全目标范围综合报告.
4. 运行全目标范围的当前范围复核, 以三个独立视角复核目标范围的全部路径. 新读者顺序阅读
   目标范围的全部路径; 限制修改范围不限制复核阅读范围.
5. 处理复核发现项; 获批修改后重跑受影响操作和复核. 只有证据, 发现项, 批准, 覆盖度和
   复核条件均为当前状态时才声明当前草稿修订收敛.

### `revise-request`: 全稿基准范围达到当前草稿修订收敛后的请求驱动修订

当全稿基准范围已经从 `revise-draft` 视角达到当前草稿修订收敛, 作者对存量内容提出任意类型的
修订请求时使用此入口. 请求可以涉及情节, 场景, 人物, 连续性, 视角, 句子或 `ai-cleanup`;
宏观结构请求可额外使用 `story-structure` Audit, 但不会因此改走 `revise-fiction` 的全书终审门禁.

1. 核对全稿基准范围和当前草稿修订收敛证据. 尚未达到该状态时先回到 `revise-draft`;
   创作或导入扩大范围时先运行 `revise-increment`.
2. agent 起草请求计划. 由你确认请求结果, 约束, 请求集合, 全稿目标范围, 初始工作集合和复核模式.
   默认选择请求复核并声明准确改动, 受影响段落和必要局部上下文; 也可明确选择全目标范围的当前范围复核.
   确认后同一轮继续已授权的分析和规划.
3. 在备份后只执行获批批次. 按实际文本和依赖变化重新计算工作集合, 超出授权范围时先由你确认.
   重跑受影响操作并组合目标范围的新操作覆盖度和全目标范围综合报告; 匹配的未变完整局部覆盖单元可以复用.
4. 保留全稿基准范围的当前草稿修订收敛证据所要求的适用子检查, 并加入新请求的检查.
   局部请求不会静默缩小当前草稿修订收敛所需覆盖度.
5. 一轮获批修改完成后, 默认通过 `review_mode=request` 以三个视角只复核声明的改动及受影响段落.
   新发现的受影响段落须经你确认再加入请求复核. 若明确选择全稿复核, 则运行全目标范围的当前范围复核, 由新读者顺序阅读全稿.
6. 和所有共享复核一样, 调用方收到独立观察后, 通过 `author-project review-brief` 生成 `reports/review_brief.md`.
   在发布每份分块报告和综合报告前核对段落、问题和原决定理由. 同一 `stage` 和发现项 `audit` 内的重复发现项
   保留原 ID 和决定, 只有实质变化才重新请求决定. 跨操作或审计时分配新 ID, 在报告中关联原 ID 和决定.
   同一行的不同问题分别分配 ID. 复核人员不读取该摘要. 再次复核时按 ID 概括新增、重复和证据变化.
7. 分别报告请求完成和当前草稿修订收敛. 请求复核不能满足全稿复核要求; 仅执行请求复核后,
   明确说明全稿目标范围的当前草稿修订收敛尚未重新验证.

叙事非虚构请直接调用 `narrative-nonfiction`. 多书籍项目和其他宿主不在 v3.1 支持范围内.

## 共享项目产物与证据

五个策略共用中性的 `.author-toolkit/project.json` 和同一组登记路径. 仅支持 schema 3.1.0;
其他 manifest 版本会被拒绝且不会被自动转换.

`author-project read` 通过 `read.mjs` 返回经过校验的有界投影, 包含解析后的路径, 完整当前范围哈希和待处理产物计数.
失败输出默认有界; `--details` 返回完整失败检查.
项目导航见 `START_HERE.md`。仅在 `--digest` 刷新成功后或后续检查报告缓存可复用时读取 `PROJECT_STATE.md`。缓存只用于导航。
`validate` 检查注册文件和当前哈希; `status` 报告当前范围, 待处理操作, 已记录阻塞和执行回执;
`status --digest` 生成发现项计数, 最新指针和下一操作等导航信息. `--scope-id` 筛选未核对批准和
`blocked` 待处理操作, 但 stale 发现项始终覆盖全项目, 因为 tracker 发现项行没有 scope ID.
增加 `--require-execution` 后, 所选范围存在未核对批准时命令退出 1; 这只检查执行证据,
不代表当前草稿修订收敛的其他条件已满足. 不带此标志时, 未核对批准不改变成功退出状态.
`status` 不判断特定操作的证据完整性, 可复用性或当前草稿修订收敛; 这些仍由当前策略按操作门禁评估.
策略在每次判定或声明当前草稿修订收敛, 以基准范围进入 `write-fiction`, `revise-fiction` 或
`revise-request`, 以及以前一范围进入 `revise-increment` 前, 必须运行 strict 检查.
同一次运行中，若范围和相关状态未变，直接复用 `check.mjs --full --json --summary` 的严格执行检查结果。单独查询时，`status.mjs --json --summary` 按操作统计失效发现项，最多显示 12 组未核对批准。全部批准仍参与检查。省略 `--summary` 可查看明细。
已记录的该状态声明或 `current-scope-review` 待处理操作不能替代该检查. strict 失败时将受影响的
待处理操作记录为 `blocked`; 不会改写批准状态或虚构执行回执.

策略常规启动或恢复时，只运行一次安装版 `check.mjs --project-root <root> --digest --json --summary`，
并添加当前策略要求的重复 `--require-sibling NAME` 参数. 五个策略都请求 `author-project` 和
`revise-fiction`; `revise-increment` 和 `revise-request` 还请求 `revise-draft`.
检查组合载荷、请求的同级技能文件与入口文件检查、项目校验和普通状态, 返回经过校验的有界
manifest 投影, 并仅在安装通过后刷新导航缓存. `preflight.mjs` 接受相同参数. 不带 `--digest` 时, 组合检查不写项目状态且 `projection` 为 null;
默认文本输出仍是不含投影的有界摘要。启动成功时按操作汇总失效发现项，保留范围哈希、回执统计、阻塞信息和警告。省略 `--summary` 可查看逐条记录。失败时保留诊断。
其只读缓存检查会隐藏旧版或与当前 manifest 不一致的 stale 缓存中的路由.
校验失败后, `--diagnose` 提供有界的已记录未验证投影、范围路径与哈希、scope 检查通过时的当前哈希验证结果和索引差异, 无需重复其他检查命令或打印完整 manifest.
存在未核对批准时, 即使项目校验通过, `--diagnose` 也会运行只读执行恢复审计. 它发现项目内 JSON 证据,
以不写状态的方式预览对账, 并分别报告可对账与无可用证据的未核对批准数. 可对账数为零表示当前证据无法修复严格执行门禁.
当前策略必须请作者选择继续寻找证据, 或结束恢复并明确该范围未达到当前草稿修订收敛; 不能把重跑修订、新范围或新基线当作执行证据的替代品.
独立 `read.mjs`、`validate.mjs` 和 `status.mjs` 保留用于定向投影、独立产物校验、严格执行门禁和详细诊断;
组合启动成功后不再重复调用它们.
[`read.mjs` 等默认返回 JSON 的命令](docs/architecture.md#cli-guide) 也接受 `--json`，输出结构不变。`validate.mjs` 和 `scaffold-report.mjs` 默认输出文本。程序调用这两条命令和 `writes.mjs` 时显式加 `--json`，先检查退出状态。如果输出无法解析，重试前先核实报告及其登记记录或执行回执。
中文计量结果直接读取 `literals` 数组，分页列表分别读取 `sentences.items` 和 `triples.items`。

- `project.json`: 项目登记, 产物路径, 以及可选的 `current_scope` 和 `pending_action`.
  不包含 `workflow.name`, `current_stage` 或 `stages`.
- `START_HERE.md` 指向 manifest、可选导航缓存和状态检查。setup 会更新已知旧版模板，保留自定义导航。
  preflight 和项目校验均不要求它存在。
- 新待处理操作最多内联 8 个产物路径. 更长的完整列表保存在 `.author-toolkit/pending-artifacts.json`,
  由 `pending_action.artifact_index` 指向, 并通过 `set-pending.mjs` 校验和写入.
  没有索引的既有长列表继续有效，setup 和检查不会自动迁移或截断它们。
  如果现有路径仍全部适用，使用 `set-pending.mjs --inherit-artifacts`，只用 `--artifact` 传入新增路径。
  CLI 在共享写锁内合并完整列表并去重。待处理操作所需的证据有变化时，省略该选项即可替换列表。
  校验通过后，投影和 `PROJECT_STATE.md` 会从完整列表中选出最后追加的本操作会话记录，再显示其余路径中的最后一条。没有匹配的会话记录时，展示前两条路径。
- `Author decisions` 只写已作出的选择，没有新决定时填 `none`。新建等待作者选择的原文替换方案时，用 `set-pending.mjs --session-note-json --digest` 提交 `work_performed` 和以候选编号为键的 `candidates`。工具逐项核对替换内容，还会核验显式提供的 `active_plan` 路径和 `prior_edit` 批准 ID 对应的执行回执，生成会话笔记并返回 `awaiting_candidates`。恢复已有记录时用 `--awaiting-candidate NOTE#C5`。笔记和先前的回执都不授予新一轮写入权限。
- `record-scope.mjs` 在共享写锁内按顺序计算当前正文哈希并记录提议范围. 作者显式确认后,
  `--confirm` 只接受完全未变的提议记录, 不会静默刷新哈希. 排除项记录当前清单中的非正文条目.
- 共享运行时契约: 保留在已安装 setup 技能的 `assets/references/` 中并直接读取,
  没有 manifest 字段, 也不复制到写作项目.
- `story-bible.md`: 记录作者意图. 已验收正文建立观察事实; 两者冲突时不能静默覆盖任一来源.
- 项目根目录的 `draft-baseline.md` 是草稿基线唯一的自动保存位置.
  `writes.mjs publish-baseline --manifest FILE --proposal PATH [--json]` 校验内部提案
  `.author-toolkit/proposals/<scope-id>-draft-baseline.md`, 保存时写入 `Status: derived` 和 UTC 时间 `Updated at`.
  替换前将上一版原样保存到 `.author-toolkit/baseline-history/<sha256>.md`.
  `diagnostics`、`characters` 等使用草稿基线的报告通过 `--dependency draft-baseline.md` 记录依赖.
  哈希变化会使依赖它的报告和覆盖单元失效, 受影响的综合报告需要重新评估.
- `audit-tracker.md`: 稳定的发现项 ID, 状态, 作者决定, 共享批准记录和报告指针.
  当前范围和待处理操作仅由 manifest 保存, 新 tracker 不再复制这些字段;
  既有 tracker 的历史摘要行保持不变.
  `author-project next-finding-id` 根据 tracker 和报告历史分配未占用的连续 ID 区段;
  `record-findings` 校验完整报告批次, 在共享写锁内以原子方式更新发现项行, 并为每份报告
  更新或插入一条 Audit runs 行; 零发现项报告也会记录运行. 它保留已有作者决定和时间戳,
  重复导入同一报告不会重复追加 Markdown 行.
  `decide` 记录单项明确决定或失效原因。对作者尚未决定的发现项，
  [`findings.mjs decide-batch`](skills/author-project/references/operations.md#recording-finding-decisions)
  在写锁内校验整批，一次更新跟踪表，再刷新复核决定摘要和导航缓存。
  标记失效前，用只读的 `decide-batch --manifest FILE --preview-stale [--finding-id ID]...` 预览。核对 `previous_reasons`，从 `batch` 中选出受影响且作者尚未决定的行，逐项补上原因。提交时仍会核对每项的报告和更新时间。
  只有 `decide-batch` 可将 `stale` 恢复为 `open`。agent 先核实同一问题确实重现且作者尚未作决定。
  CLI 核对报告身份和输入版本，并从每条记录取回各自的失效原因。调用方将结果记入会话笔记。
  `writes.mjs record-approval` 在同一写锁内校验并原子追加一条批准行到 `## Approvals` 表,
  可选 `--supersede` 将指定的旧批准标记为 `superseded`, 仅更新其 `Status` 和 `Updated` 单元格.
- `PROJECT_STATE.md`: 生成的导航缓存. 调用 `author-project` 的 `status --digest`, 在共享状态写入后重新生成;
  策略常规启动或恢复改用组合的 `check --digest` 操作.
  生成前运行与 preflight 相同的完整项目校验, 包括当前稿件哈希, tracker 和备份索引中的执行证据.
  UTC `Generated at` 和 `Validation at generation: passed` 仅表示生成时快照, 不代表当前健康状态,
  执行门禁或当前草稿修订收敛; 复用前重新运行 preflight.
  它指向当前范围及哈希, 待处理操作, 发现项计数, 当前范围的执行证据, 当前计划, 最新会话与报告和下一操作.
  它还指向已记录的覆盖索引, 每个操作的综合报告, 以及按复核模式和视角选择的当前范围复核任务.
  这些指针不证明证据通过校验或当前有效; 使用 `check --full` 校验所选证据. 缓存最多 50 行,
  保留这些导航链接而不枚举覆盖单元.
  当前范围存在未核对批准时, 缓存明确指出严格执行门禁会失败, 并隐藏原记录的下一操作,
  改为显示用于协调的 `revise-draft`; 否则保留原记录并标注策略门禁尚未评估. 零未核对批准本身不代表当前草稿修订收敛.
  manifest, tracker 和当前证据仍是权威来源; 缓存不提供批准, 也不替代证据读取.
  生成时为校验读取当前稿件和备份索引, 但不复述其内容, 也不读取完整报告.
  常规导航使用缓存指针, 按需读取目标产物或计数, 不输出已登记会话或备份目录的完整文件清单.
  使用[会话笔记模板](skills/author-project/assets/session-note-template.md)确定已登记会话路径、UTC 文件名和固定导航字段.
  旧 tracker 中的 `Next action` 保留为回退. 最新文件优先使用文件名开头的 UTC 时间戳,
  无时间戳文件使用修改时间. 最新报告扫描排除可丢弃的 `review_brief.md` 决定摘要.
  Targeted follow-up after routine `check --digest` 部分仅在需要针对性后续检查时,
  指向 `author-project status` 以查看已记录阻塞和执行证据, 并指向 `validate` 以检查当前哈希和缺失路径.
  未由缓存链接的注册报告和会话是按需读取的历史记录,
  不是废弃产物; 报告仍可能是可复用证据. `status` 不把缓存作为数据源.
- `reports/`: 诊断上下文和机器可读结果. 重新审计生成新报告, 不覆盖已交付报告. 可复用
  覆盖单元和持续更新的覆盖索引也保存在登记的 reports 路径下. `review_brief.md` 是从 tracker 的
  resolved 和 dismissed 发现项派生的可丢弃摘要, 用于复用决定, 不作为 reviewer 输入或权威决定记录.
  使用 `node <setup-skill-root>/scripts/review-brief.mjs --project-root <root>` 生成并校验;
  也可使用 `node <setup-skill-root>/scripts/validate.mjs --review-brief <path> --tracker <path>` 独立校验现有摘要.
  使用 `node <setup-skill-root>/scripts/coverage-index.mjs --manifest <manifest> --entry <entry.json>`
  注册一个完整操作条目: CLI 校验完整局部覆盖单元, 来源与综合报告, 每个覆盖单元 `dependencies`
  `(path, sha256)` 与 `source_report.inputs`（`version_type: "sha256"`）的一致性及当前范围
  （`check --full` 共享同一依赖校验）, 保留其他操作并在共享写入锁下原子更新覆盖索引.
  用 `coverage-index.mjs --manifest FILE --inspect prose` 按正文路径和审计名核对标准 18 项, 可重复 `--audit NAME` 和 `--path PATH` 收窄范围.
  从 `first_needed` 续做。每个完整局部覆盖单元用 [`scaffold-report.mjs --preset prose --record-findings --accumulate prose`](skills/author-project/references/operations.md#scaffold-report) 一次核对子检查、发布报告、登记发现项并更新覆盖索引，`coverage.registration.first_needed` 返回本次所选路径上的首个缺口。完整选择和依赖未变且没有排除项时直接使用该结果。分批处理路径、有排除项、输入或依赖变化、中断恢复时，重新检查整个选择。
  综合报告用同一命令，设 `audit: "prose"`，由 CLI 根据核验过的单元生成来源链接和子检查集合。默认要求当前范围全部 18 项，用 `--audit NAME` 和 `--input PATH` 明确收窄。报告声明与所选范围冲突时，发布前就会停止。
  登记和 `check --full` 按中文规则核对子检查, 逐对验证所选路径和审计. 输入变化仍作为非阻断差异报告, 失效证据不能复用.
  语义覆盖, 证据复用和综合判断仍由当前写作技能负责.
- `sessions/`: 已完成工作, 待决事项, 备份路径和停止位置.
- `backups/`: 获批修改前的稿件备份. 其索引还保存 edit 批准的写后执行回执和 restore 批准的完成恢复记录.
  `author-project status` 按范围报告未核对批准, 不读取正文内容, 也不把历史输出与后续文本比较.
  备份本身不能证明执行; 其他批准未核对时, `record-backup` 阻止新编辑批次, 包括纯创建批次.
  `complete-write` 发布获批的准确内容（支持内联 UTF-8 `content` 与 `output_sha256`,
  或对非删除操作互斥提供项目根内的相对 `content_file` 与可选 `output_sha256`,
  严格按 UTF-8 解码并保留 BOM）, 验证每个输出, 并在同一次调用中生成已保存写入后证据和关联回执.
  `chapter-revision`、`prose` 或 `ai-cleanup` 批次仅对匹配的已确认范围内的正文稿件执行 `modify` 时,
  除非你要求暂停或核对范围, 使用 `complete-write --verify --propose-scope --auto-confirm-scope`.
  只有验证通过, 范围 ID、描述、有序路径、排除项及其余哈希均匹配时, CLI 才自动确认更新后的哈希.
  核对退出码为 0, `verification.valid` 和 `scope_proposal.valid` 均为真, `scope_proposal.current_scope.status` 为 `confirmed`.
  仅用 `--verify --propose-scope` 时, 新提议保持 `proposed`. 重试只读取范围. 出错、记录缺失或仍为提议时,
  先核查并按需恢复, 仅在作者显式确认后运行 `record-scope.mjs --confirm`. 不为修复范围重复写入正文.
  `record-execution` 仅用于中断或历史证据恢复.
  `reconcile-executions` 只根据已保存写入后证据补录回执, 无法证明的批准保持未核对.
  `preflight --diagnose` 先审计可恢复性, 在没有可用证据时明确需要作者决定的终局, 不反复暗示重跑即可修复.
  `check-index --explain` 为身份不一致提供只读备份索引检查, 不迁移历史记录或添加执行回执.
  它区分非写入批准误用与普通 edit 备份不匹配, 不猜测缺失的历史 edit 批准.
  恢复也需要作者批准, 并保留独立的安全备份路径.
- `handoffs/`: 当前证据和下一操作的交接指针.
- `paths.creation`: 创作产物路径, 默认 `.author-toolkit/creation/`, 包含
  `state/current.md`, `state/chapters/`, `state/volumes/`, `batches/` 和 `staging/`.

章节和卷故事状态从已验收正文和有版本的来源派生, 用于续写; 它不能替代故事圣经的意图或正文事实.
被拒绝的暂存稿不会进入故事状态或正文范围.

实际路径以 manifest 登记为准, 包括自定义位置. 在稳定操作门禁处, 可在 `write-fiction`,
`revise-fiction`, `revise-draft`, `revise-increment` 与 `revise-request` 之间切换并复用这些产物,
无需第二套项目目录或共享状态重置. 切换不会自动恢复待处理写入.

证据是否可以复用, 由 `operation`, `scope_id`, 输入版本, 覆盖度, 子检查和依赖共同判断.
新范围需要作者确认. 输入或依赖变化时, 受影响证据标为 `stale`; 旧报告符合 schema 并不代表
它是当前证据. 创作批次验收不等于当前草稿修订收敛; 增量修订完成后仍按当前草稿操作门禁重新判断.

创作批次还记录计划, 所选上下文和目标输入的依赖指纹. 返回暂存稿时重新计算依赖指纹.
纳入的依赖变化需要重新复核或规划; 无关正文增长只要求刷新发布范围, 不会单独使暂存内容失效.

`pending_action` 只记录一项操作. 每次转换时, agent 将下一项已授权操作记为 `in_progress`,
写明原因、关联产物, 保存操作一致的会话记录并刷新导航缓存 (`--digest`). 实际阻塞记为 `blocked`.
`awaiting_author` 指明需要你作出的决定. 明确暂停或已完成请求时, v3.1 也将当前操作记为 `awaiting_author`,
写明暂停或结束原因, 无需你再答复. 待处理操作不能授权发布或恢复正文写入.

### 暂存, 提交与恢复

AI 草稿先写入 `staging/<batch-id>/`, 作者和混合批次也遵守相同的暂存与验收规则. 提交时,
每个新文件必须仍不存在, 每个已有目标必须匹配已验收输入 hash, 且每个已有目标必须先备份.

提交日志在发布正文前写入. `complete-write` 通过临时同目录文件校验和原子 rename 发布每个文件,
在每次状态转换后更新提交日志, 并生成证据关联的执行回执. 提交日志协调多文件批次, 但不声称整个批次是一个文件系统事务. 中断时
记录已完成和待处理动作, 停止自动发布.

恢复需要单独明确批准, 指明提交或备份以及准确文件. 先为当前内容建立安全备份. 对该批次新建的
文件, 先移入安全备份再从正文稿件移除. 作者外部改动通过 `creation-import` 协调, 不能静默刷新
hash 或故事状态.

### 覆盖度与分块复核

只有来源报告身份, 操作, 准确路径和 hash, 请求的子检查及依赖全部匹配的完整局部覆盖单元才能复用.
原范围保持与来源报告绑定, 组合后的覆盖索引和新综合报告使用目标范围. `partial`, `skipped`,
`stale` 的覆盖单元和综合报告单元都不能复用. 无关修改可保留未受影响的局部覆盖单元, 但受影响的卷,
故事阶段, 当前范围或全书综合报告必须按当前输入重新评价.

报告和会话记录要区分本轮实际读过的文本、执行的检查、复用的证据和剩余缺口。仅取得文件或读过节选不足以证明全文重读。文件或依赖变化会使相关证据失效。

在授权范围内，[`author-review`](skills/author-review/SKILL.md#run-layered-reviews) 会直接分派可执行的复核任务。隔离上下文数量有限时依次执行。只有你指定交接、宿主无法隔离或实际分派失败且无法恢复时，才转为独立会话交接并记录原因。

`author-review` 分层复核时先按块阅读正文，再按卷或故事阶段综合，最后综合全书。只有一份子报告且覆盖相同文本时，综合报告可以简写，仍要单独给出判断并记录子报告哈希。 `intent` 与
`standards` 可以并行。新读者按顺序阅读，每个新版本都从独立上下文开始。续读只能恢复同一复核任务、
同一版本且已核验的读者状态。读过旧版或收到指定问题提示的读者可以做定向复读，结果单独记录，
不计入独立复核覆盖度。`collect` 会逐一核对每个单元和综合报告的逻辑复核人及上下文来源。
摘要和提取的故事状态不能替代正文阅读. 请求复核只按顺序读取声明的改动及受影响行段,
不能据此建立全稿新读者阅读链. `full` 只表示所选复核模式要求的单元均完成, 不表示未读的目标范围文本已覆盖.

Finding v2 和 report v2 的版本保持不变, 创作操作不加入封闭的报告 v2 `stage` 枚举.
共享工作流从已安装 setup 技能的 `assets/references/` 直接读取这些契约; 独立技能从各自技能目录读取 finding v1.
创作批次, 提交日志, 故事状态, 覆盖单元和覆盖索引, 复核任务和读者状态使用独立产物契约.
项目登记的源契约为 `references/project-schema-v3.1.json`, 它与其他共享契约一起镜像到已安装 setup 技能中.

随仓库提供的中英文 examples 使用 v3.1 manifests, 保留手写的报告和恢复会话作为校验 fixture.

## 恢复, 切换与返工

在已登记项目中再次调用 `write-fiction`, `revise-fiction`, `revise-draft`, `revise-increment`
或 `revise-request`, 说明要继续, 审阅报告, 切换策略还是返工. 五个用户入口通过同一份 manifest,
tracker, 故事圣经, 报告, session notes, 备份, handoff 和适用的创作状态恢复上下文,
并根据当前范围, 待处理操作, 证据和依赖决定下一步.

恢复时, agent 重新核对输入、依赖、证据和已有决定. 如果旧会话停在逐项询问发现项或等你选择下一项操作,
会从首个未完成的已授权步骤自动续跑. 已明确的暂停、收窄范围和仍需你决定的创作问题会保留.
恢复中断的转换时, 已写入的会话记录会直接复用.

如果旧会话停在草稿基线确认或写入批准环节, 继续运行 `revise-draft` 即可.
它会按已确认的范围和正文版本核对已有提案, 对不兼容或失效的提案重新生成并复核, 然后自动保存.
项目根目录中经核验仍有效的 `confirmed` 草稿基线可继续使用. 旧的自定义位置保留作历史记录,
agent 会在 `draft-baseline.md` 重建草稿基线. 既有批准和执行回执均保留.
如有获批写入中断, 先按恢复流程处理, 再刷新涉及的文件.

使用其他策略时可以保留暂存稿. 返回后根据依赖指纹和当前项目状态决定重新复核还是重新规划.
策略切换和待处理操作都不会自动发布它.

恢复备份需要明确请求和作者确认. 继续流程, 切换技能或重新生成报告不会自动恢复备份, 也不会自动
改写旧报告.

## 独立技能

六个旧技能保留原名称, 触发方式和独立行为, 可以不进入共享创作或修订流程直接调用:

| 技能 | 用途示例 |
| --- | --- |
| `fiction-workshop` | "以发展编辑视角分析第 3 章." |
| `character-archetypes` | "分析这个角色的原型组合." |
| `story-structure` | "审计这份稿件的宏观结构." |
| `narrative-nonfiction` | "设计这本书的读者转变弧线." |
| `prose-mechanics` | "对第 7 章运行 echoes 审计." 共 19 项独立审计, 中文 AI-Isms 也走这里. |
| `avoid-ai-writing` | "仅检测这一章英文文本的 AI 写作模式, 不改写." 上游独立目录保留英文规则. |

通过宿主的技能命令或技能选择器，以准确且不带命名空间的技能名调用。

中文 AI 写作检测或改写请调用 `prose-mechanics` 的 AI-Isms 审计. 它使用本地中文目录;
独立上游 `avoid-ai-writing` 保持英文专用. 共享 `ai-cleanup` 会按实际中英文片段选择对应程序.
AI 关联发现只描述文本模式, 不能证明文本由 AI 生成.

## 语言与格式支持

共享流程处理 Markdown 和纯文本, 核心语言为中文和英文. 中文 `prose` 审计使用
`skills/prose-mechanics/references/chinese-rules.md`, 包括中文分句, 字符计数, 分词方法声明,
中文语法规则及本地词表. 中文 `full` 表示请求的中文子检查已完整执行, 不表示英文指标或
英文检测器获得了等价结果. 未实际执行的片段和子检查仍须记录为 `partial` 或 `skipped`.

工作流报告标题, tracker 列名和状态值继续固定使用英文, 作为机器可读 Markdown 契约.
中文说明, 发现项文本, 引文和稿件路径可正常使用中文. JSON 字段, 机器键和封闭枚举
继续遵循原有版本契约. 其他语言使用文档中的降级规则. 自然语言使用
[受控术语表](references/terminology.md) 中的固定中文用语.

## 验证状态

3.2.0 工作树的仓库检查已通过: 398 项协议测试和 13 项默认校验, 详见
[docs/VALIDATION.md](docs/VALIDATION.md). 有界盘点与导航检查仅为静态契约验证,
不代表新的宿主 setup 运行或上下文降噪实测. 通用本地源安装已发现全部 16 个技能, setup 共享载荷,
自包含安装检查与校验 CLI, 项目内 schema 和独立技能本地契约均已验证. 完整宿主流程,
`revise-increment` 与 `revise-request` 端到端运行和百万字稿件的创作质量仍未验证.

## 开发与产物校验

开发包需要 Node.js >= 22, 通用技能安装器需要 Node.js >= 22.20. 修改校验实现后,
重新生成纳入版本控制的 setup 运行镜像:

```bash
npm run sync:setup-runtime
```

安装依赖后在仓库根目录运行以下检查. 部署测试会核对镜像, 并在禁止加载外部运行包的环境中执行安装版载荷, 校验和项目状态 CLI:

```bash
npm test
npm run validate
```

可用对应 CLI 参数直接校验项目根目录, manifest, report 和新产物. 新参数包括创作批次, 提交日志,
故事状态, 覆盖产物和复核任务; 准确参数名以当前安装的 `--help` 为准:

```bash
node scripts/validate.mjs --help
node scripts/doctor.mjs --project-root /path/to/writing-project
node scripts/preflight.mjs --project-root /path/to/writing-project
node scripts/validate.mjs --project-root /path/to/writing-project
node scripts/validate.mjs --manifest /path/to/.author-toolkit/project.json
node scripts/validate.mjs --report /path/to/report.md
node scripts/validate.mjs --project-root /path/to/writing-project --draft-baseline draft-baseline.md
node scripts/status.mjs --manifest /path/to/.author-toolkit/project.json --scope-id scope-001
node scripts/writes.mjs check-index --manifest /path/to/.author-toolkit/project.json --explain
node scripts/intake-inventory.mjs --project-root /path/to/writing-project
node scripts/range.mjs --project-root /path/to/writing-project "manuscript/1.md:1:56-71"
```

调用者通过 `review-job.mjs prepare --project-root DIR` 从标准输入提交 JSON 阅读安排。单文件可一次读完时可省略分块，请求复核始终要指定行范围。CLI 按已确认范围核对正文，生成任务，并为新读者建立独立的零进度读者状态。详见[复核任务和单元](skills/author-review/references/chunked-review.md#review-job-and-units)。

`validate.mjs --review-job FILE` 逐项显示通过校验的复核任务所声明的进度和下一步。
分派前加 `--project-root DIR` 校验已确认范围、文件顺序、实际稿件哈希、行数和新读者任务关联的读者状态。同时按任务核对已完成单元的正文和直接子报告版本。加 `--json` 可取得 `job_sha256` 和下一单元的 `review_unit`，供调用者核对身份、阅读范围和必需输入。`check --full` 同样核对与已确认范围匹配的所选任务行数。
意图与一致性、写作标准视角的单元满足推进条件时，先核对实际阅读、独立性与覆盖情况，再用 `scaffold-report.mjs --review-job PATH --advance-job JOB_SHA256` 配合 `--record-findings --json` 发布。工具只关联本次登记的报告，更新后的任务和下一单元见 `review_job`。新读者视角单独发布报告，保存读者状态后再用 `review-job.mjs advance`。若发生错误，先核对报告、跟踪表和任务。报告已登记但任务尚未关联时，只补做 `advance`。中断后按[调用流程](skills/author-review/references/chunked-review.md#caller-loop)恢复。
调用者核实证据后，在授权范围内同轮推进到分卷和全书综合报告及结果汇总。
单独指定 `collect` 时，仅评估已有证据并列出缺口。

当 `next` 为 `collect` 时，直接汇总结果。意图与一致性、写作标准视角的 `next` 为 `volume:<volume_id>` 或 `book` 时，如果刚登记的报告是唯一的直接子报告，可直接使用 `review_job` 或单独运行 `review-job.mjs advance --next-synthesis-input` 返回的下一单元 `synthesis_input` 和摘要。恢复任务或未返回这两个字段时，运行
`validate.mjs --project-root DIR --review-job FILE --synthesis-input --child-sha256 'PATH=HASH' --json`，逐份提供直接子报告发布时的路径和哈希。
除该视角允许的任务材料外，只将校验结果中的 `synthesis_input` 交给复核人。它保留正文和子报告版本、本轮观察和正文范围，剔除编号映射、历史决定和调用者批注。
派发时直接传递 `synthesis_input` 的 JSON 内容。推进这两类综合报告时，必须带上派发时的 `--synthesis-input-sha256 HASH`。命令用已核验的子报告重算摘要并比对。会话笔记保存实际派发内容和返回的 `synthesis` 引用，通过所引报告的 `inputs` 追溯子报告路径和版本。哈希本身无法证明复核人读了哪些材料。新读者仍只沿用自己的读者状态。详见[视角隔离](skills/author-review/references/chunked-review.md#perspective-isolation)。

`revision-plan.mjs verify --summary` 只统计已通过校验的当前计划。它按跟踪表状态列出发现项 ID，单列未匹配的 ID，并统计尚未填写作者决定的行数和各状态的批次数。发现项移出计划不能证明已解决，全项目的失效发现项数量也不能代表本轮剩余工作。已知批次时，`verify --batch ID` 校验整份计划后只列出匹配的批次行和明确关联的发现项及作者决定。拆分批次、间接关联另行核对。

重新规划时，agent 在 `Plan changes` 中按发现项 ID 或请求追踪原有工作，区分旧问题复现与首次发现，对照前后版本判断修改是否引入了问题。已有证据支持的原定工作通常排在独立新增建议之前。重复复核前，在调用方的会话笔记中写明受阻的发现项 ID 或请求、缺少的证据、变化的依赖，以及无法先做其他独立工作的原因。同一版本、同一视角的一次复核可供多项复验。最终仍须在最新版上满足全部视角和覆盖要求。

`revision-plan.mjs patch --project-root DIR --plan PATH` 输出 Markdown 草稿。重复传入 `--row` 可一次更新关联的发现项和批次。可用 `expect` 核对单元格原值，用 `--append-change` 在 `Plan changes` 下追加一条记录。
仅改计划行且输入版本未变时，给 `patch --refresh` 传入 `{"inputs":"unchanged"}`。版本有变化时，`revision-plan.mjs refresh-inputs --project-root DIR --plan PATH` 只读返回按阅读顺序排列的正文版本和原计划使用的基线哈希。核对证据后再提交这些版本。`patch --refresh` 从标准输入的 JSON 读取同一范围的输入版本、报告引用及待处理行，保留已记录的作者决定和已完成批次，输出前校验草稿。调用者仍须判断哪些证据与发现项适用。加上 `--save` 可在共享写锁内新建 `.author-toolkit/revision-plan/<新 ID>.md`，保留已有计划，以 JSON 返回路径和哈希。采用前复核输入版本并运行 [`revision-plan.mjs verify`](docs/architecture.md#project-inspection-validation-and-writes)。

`intake-inventory.mjs` 以只读 JSON 返回全部正文路径, Unicode 码点数, 原始字节 SHA-256 和非正文排除项.
文件必须是合法 UTF-8. 确定性的盘点顺序不代表阅读顺序或 scope 确认; `record-scope` 仍在共享写锁内重新计算哈希.

`range.mjs` 解析作者给出的行内字符区间; 行号和字符位置均从 1 开始且包含端点, 字符按 Unicode 码点计数.

使用 `scaffold-report.mjs --output-dir` 生成报告或 `set-pending.mjs` 记录会话时, 让 CLI 自动取 UTC 时间.
同秒生成的文件名和自动报告 ID 可在 `Z` 后追加 `-002`、`-003` 等序号, 请使用返回的路径和 ID.
显式指定时间会固定派生文件名; 若领先系统时钟超过五分钟, CLI 会提示.

`scaffold-report.mjs --help` 说明不可覆盖的共享报告生成命令. 对每份报告, 调用者提供
`skill.name`; CLI 从该安装技能的 `SKILL.md` 声明填充 `skill.version`, 并拒绝不一致的已填版本.
可选的阶段预设会填充确定性的信封字段和当前 scope 中记录的哈希; 调用者仍提供语义字段和非
scope 输入版本. 可重复的 `--dependency PATH`（无论是否使用 `--preset`）会计算项目根内非
scope 普通文件的 SHA-256 并追加为 `sha256` 输入, 拒绝重复路径. 除复核报告外，省略 `findings` 时会补充 `findings: []`。发布前会校验完整报告。
使用 `--preset intake` 且 `skill.name` 为 `revise-draft` 时, 正文还必须按任意顺序包含已安装
intake 报告模板中的每个项目符号标签和二级标题. 此模式检查当前 scope 的时效性, 并要求正文清单
按阅读顺序为每个 scope 文件提供一行准确数据。范围确认后，表格只保留表头和分隔行，加 `--fill-inventory` 可按已确认顺序自动填入路径、Unicode 码点数和 SHA-256。省略此选项时会校验已填的表格。每次从新模板开始，用 `--author-goal TEXT` 单独传入最新请求，未说明时传 `unknown`。此选项要求正文里只有一个空白或 `unknown` 的目标字段。已完成的授权留在会话笔记和执行回执中。此模式拒绝用 `--input` 缩小范围，同时保留非 scope 的
`envelope.inputs` 和 `--dependency` 输入. 仅新建发布前, 凡带有 `location.quote` 且
`location.file` 匹配当前哈希 `sha256` 输入的发现项, CLI 都会按原文或有序省略号片段核对引文
（提供 `location.line` 时限定在 `location.line` 至可选 `location.end_line` 行区间内）.
复核任务提供必需输入，复核人判断实际覆盖情况和发现项。其他预设仍使用范围中记录的哈希。

报告正文和信封文件使用 UTF-8。重查 `diagnostics` 和 `characters` 时，根据当前稿件撰写结论，并逐项核对受影响的旧疑问。若范围、操作和审计相同，且某个共同输入的哈希已变，CLI 会拒绝在保留的旧报告整篇正文后追加内容。仅共用标题和语言覆盖说明不会触发检查。个别判断是否仍然成立，需要结合正文核实。

新建 `current-scope-review`（含请求复核）和 `final-review` 报告时，复核人运行 `stage-review.mjs --project-root DIR --review-job PATH`，从标准输入提交 JSON 原稿。汇总多个视角时省略 `--review-job`。行级发现项须填写简短的 `location.quote`。跨段问题用能体现关联的最小连续范围，注明起止行，用省略号连接原文片段。报告正文可用发现项 ID 或 `` `路径:行号`「引文」 ``，也可标明起止行。CLI 核对这些引文，仅在分配范围内唯一匹配一行时提示可能的行号。复核人回看原文、修正后重新提交。调用者另行核对叙述中的行号。
`## Review reconciliation` 标题由 CLI 生成，暂存和发布时都会检查所交正文是否误含该标题。每次提交都会得到独立的原稿路径和三份最终输入文件各自的文件名。
核对发现项后，调用方运行 `stage-review.mjs --project-root DIR --finalize DRAFT_PATH --review-draft-sha256 HASH --review-draft-count N`，从标准输入提交含 `body`、`envelope` 和 `dispositions` 的 UTF-8 JSON 对象。使用返回的路径，已有文件不会被覆盖。与 `--advance-job` 同用时，`--cleanup-inputs` 会等到任务更新成功后再清理。
发布时，将复核人交回的 `path`、`sha256` 和 `finding_count` 分别传给 `scaffold-report.mjs` 的 `--review-draft FILE --review-draft-sha256 HASH --review-draft-count N`。在 `--review-dispositions FILE` 中为每个临时 ID 指明最终发现项或排除原因。没有意见时，原稿仍须包含 `findings: []`，数量填 `0`，处置列表用 `[]`。
CLI 核对原稿字节和数量，在 `Review reconciliation` 中保留每条完整观察、当前位置和去向。复用 ID 时，最终信封的 `issue` 沿用历史描述。旧报告仍可读取。详见[报告脚手架](skills/author-project/references/operations.md#scaffold-report)。

复核草稿中有观察时，调用者将项目清单、原稿路径、哈希和数量交给 `findings.mjs review-matches`，对照历史观察与已有决定。同一份草稿的输入和决定记录未变时，可复用查询结果。`--summary` 每条观察最多显示三个候选。拟分配新编号的观察若有 `omitted_count > 0`，先将 `--summary` 换成 `--source-id ID`，按临时编号查全候选和理由。可重复使用该参数，一次核对多条观察。将历史 `issue` 与 `observed_issues` 中不同的审阅原话对照。多个编号都可能适用时，在报告里列出相关旧编号，写清判为相同或不同问题的依据。行号相同不足以认定是同一问题。重提近期修改过的段落时，先核对原候选与作者决定，说明还存在哪个问题、是否会损失作者选择保留的效果。

按编号对照跟踪表和审阅原话，可用只读命令 `findings.mjs inspect --manifest FILE --finding-id STANDARD-004 --finding-id STANDARD-017`。将编号参数换成 `--status open --status stale` 可列出相应记录，还可按 `--stage` 和 `--path` 筛选，用 `--offset` 传入 `next_offset` 翻页。决定引用的 `current_report` 与实际观察所在的 `report` 可能不同。证据时效和完整决定历史须另行核查。

新建编号时，在该条原始观察的[处置记录](skills/revise-fiction/references/report-examples.md)中用 `comparisons` 逐一列出带 `compare_if_new` 标记的旧编号及理由。预览和发布都检查完整集合，包括摘要省略的候选。调用者判断问题是否相同，并说明原决定对这次判断的影响。

每个保留的 ID 只对应一条原始观察时，省略最终信封的 `findings` 即可保留本轮判断、位置和建议。合并或修正时需提供完整的最终数组，每条改变 `severity` 或 `confidence` 的映射都须写明 `adjustment_reason`。用 `scaffold-report.mjs --preview` 可预览最终发现项与变化字段，报告和跟踪表均保持原样。合并发现项或改变严重程度、置信度时，发布须通过 `--preview-sha256 HASH` 提交预览返回的 `preview_sha256`。任务分配、输入、映射或最终内容有变时需重新预览。单纯复用 ID 无需额外预览。

使用复核预设时，CLI 从原始草稿补齐省略的身份字段，并核对草稿已声明、最终输入中省略的
登记报告目录下的 Markdown 子报告哈希。调用者仍须核实复核人隔离情况和实际覆盖。
JSON 结果中的 `sha256` 对应发布后的报告文件。

使用 `.author-toolkit/.tmp/` 下的一次性输入时，单份报告用 `scaffold-report.mjs --record-findings --cleanup-inputs --json`，临时修订批次在 `writes.mjs complete-write` 上加 `--cleanup-inputs`。报告登记或写入回执成功、所请求的验证通过后，CLI 只清理本次传入的临时输入。后续汇总或恢复仍需使用的输入要保留。

调用者核实是同一问题且报告 `stage` 和发现项 `audit` 相同后，可在 `scaffold-report.mjs --record-findings`
中为每个重复发现项传入一次 `--reuse-finding-id ID`，同时省略 `technique` 和 `issue`。
CLI 在写锁内按历史记录补齐这两个字段。保留当前位置，并在报告正文中按 ID 记录新证据。

`evidence-retention.mjs --help` 说明可选的有界证据保留. 默认项目保留所有历史证据.
只有显式 `--enable --apply` 才迁移发现项身份并删除无引用的旧审计产物;
正文、备份、写入批次和执行证据永不进入删除候选.

`review-brief.mjs --help` 说明确定性的复核决定摘要生成命令.
它保留 tracker 中每个 resolved
和 dismissed 发现项的实际位置, 完整决定原因和报告路径, 校验完整结果后按需原子替换摘要。
未指定时间戳且生成内容未变时，沿用原摘要和时间戳。

常规修订检查使用 `check.mjs --full --json --summary`，保留版本不符、阻塞信息和失败诊断。成功时 `status.recorded_blockers` 保留全项目的失效发现项总数 `stale_finding_count`，用 `stale_by_operation` 按操作汇总，同时保留所选范围的 `blocked_pending_action`。需要逐项查看登记记录和 `stale_findings` 时省略 `--summary`。
`evidence.review_coverage` 按模式和视角列出所选任务的实际路径及输入匹配情况。
项目校验通过时，某一视角仍可能指向旧版。即使 `jobs_complete: true`，也要另行收集并核实关联证据。
用 `validate.mjs --project-root DIR --report FILE [--report FILE]... --json` 批量查看报告哈希、
覆盖声明、发现项 ID 和输入版本比对。加 `--details` 可查看完整列表。

中文词频审计可给 `prose-mechanics` 的 `chinese-sentences.mjs` 多次传入 `--literal 词语`，按行统计当前文件的字面命中。用 `--summary` 一次取得整份文件的句数、平均句长、中位数、最小值和最大值。加 `--lines 起行-止行` 可按起句行选取段落。查询明细时省略 `--summary`，按顶层 `next_offset` 翻页，直到值为 `null`。

`terminology.mjs --help` 按节或预设输出已安装受控术语表且不检查项目状态: 支持
`--preset setup`, `--preset setup-report`, `--preset reporting`, 以及面向非复核诊断报告和
发现项状态更新的精简 `--preset report-findings`.

这些命令只覆盖仓库级契约, 不代表宿主运行验证或创作质量. 宿主版本, 已完成检查和限制见
[docs/VALIDATION.md](docs/VALIDATION.md).
