---
name: dialogue-board-conventions
description: Coding conventions for the Dialogue Board web app (React + Vite frontend in client/, Node server.js backend, dialogue.json storage). Load before adding, changing, or reviewing any code in client/, server.js, vite.config.js, or package.json.
---

# Dialogue Board 代码规范

修改网页代码（`client/`、`server.js`、`vite.config.js`、`package.json`）前先读这份规范，写完后按文末的检查清单自查。

## 1. 目录结构与职责

```
server.js                 // 后端入口：Node 原生 http，路由 /api、托管 dist/、读写 dialogue.json
server/                   // 后端模块：llm.js（OpenAI 兼容接口客户端）、prompt.js（润色和预测共用的提示词工具：读 skill、场景台词、人物设定、参考资料、解析 JSON）、refine.js（润色）、predict.js（AI 预测后续台词）、aiLog.js（预测、润色和剧情讨论日志）、chat.js（剧情讨论）、profile.js（从台词参考生成性格档案）、styles.js（读写 styles.json）、trash.js（回收站：删除、恢复位置、彻底删除）、references.js（抓取额外要求里的参考链接）
.env / .env.example       // LLM 配置（.env 不提交；新增配置项要同步写进 .env.example）
dialogue.json             // 台词数据（运行时生成，不要手动改结构）
styles.json               // 润色的三个风格（网页 /styles 页面和 dialogue-refiner skill 共用）
vite.config.js            // root = client，构建输出到 dist/
prd/                      // 产品需求文档
plans/                    // 开发计划：待提交、近期要做、候选功能（做完就勾掉）
client/
  index.html
  src/
    main.jsx              // 入口，只负责挂载 <App />
    App.jsx               // 全局 Provider + 路由表，不写业务逻辑
    styles.css            // 全局样式（唯一的样式文件）
    page/                 // 页面（每个路由一个）：持有数据和状态，调用 service，组装组件
    component/            // 组件：只负责显示和交互，数据和回调都通过 props 传入
    service/              // 非 UI 逻辑：api.js（后端请求）、routes.js（网址生成/解析）、storage.js（localStorage）、cast.js（作品人物 / 场景登场人物的状态同步）、trash.js（回收站弹窗的勾选）、reorder.js（拖动排序的共用规则：`isMove` / `moveId` / `gridInsertionIndex` / `applyGroupOrder`，`LineList` 和 `SceneList` 都用）
    translation/          // 界面文案：cn.js、en.js，以及 index.jsx（LanguageProvider、useTranslation）
```

- **page** 可以用 `useState` / `useEffect` 管理数据、调用 `service`；一个文件一个页面，命名为 `XxxPage.jsx`。现有页面：`HomePage`（作品列表）、`WorkPage`（某个作品的场景和人物）、`ScenePage`（某个场景的台词）、`StylesPage`、`NotFoundPage`。
- **component** 不直接调用 `service/api.js`、不直接 `fetch`。组件内部只保留纯界面状态（比如菜单是否打开、输入框草稿）。
- **service** 只导出普通函数；`api.js` 的函数返回 Promise，出错时抛出带后端 `error` 信息的 `Error`。
- 新增文件夹前先确认现有的四个文件夹放不下。

### 可复用组件（新功能优先复用，不要再写一份）

| 组件 | 用途 |
| --- | --- |
| `AppLayout` | 所有页面共用的外框：标题（回首页）+ 语言切换 + `<Outlet />` |
| `IconButton` | 只有图标的按钮，props：`icon`（`'pencil'` / `'bin'`…）、`label`（无障碍名称和提示）、`onClick`、`danger`、`className`（追加在 `icon-btn` 后面）。现有 `pencil` / `bin` / `gear` / `copy` / `check` / `close` / `retry` / `translate` / `grip`，新图标加到它的 `ICONS` 里，**不要再单独写图标组件** |
| `LineItem` | 一句台词：ID、"中文名：中文" / "英文名: 英文"（名字来自 `speakers.js` 的 `speakerNames(speaker, cnNames)`），行尾齿轮（编辑）、铅笔（润色）、翻译、复制、垃圾桶（删除）五个图标，只在悬停 / 聚焦这一行时显示；ID 前面有拖动手柄（`grip`），同样悬停时显示 |
| `LineList` | 场景的台词列表（`<ol>`），负责调整顺序：用 Pointer Events 拖手柄（鼠标、触屏都能用，不用 HTML5 `draggable`），或者聚焦手柄按 ↑ ↓；松手后 `onReorder(ids)` 交给页面保存。拖动状态只在这里，`LineItem` 只接收 `dragHandleProps` 和 `dragClass` |
| `ActionMenu` | 铅笔图标 + 下拉菜单，传 `items: [{ label, onClick, danger }]` |
| `TextInputDialog` | 输入一个文本的弹窗（首页重命名场景用它） |
| `ConfirmDialog` | 需要先说明再确认的操作用的弹窗：标题 + 说明（`children`，可以是列表）+ 确认 / 取消（复制场景用它）。行内的简单确认（如删除）仍用行内确认 UI |
| `WorkList` / `WorkItem` | 首页的作品卡片列表：新建、重命名、删除（确认里说明会删掉几个场景、几句台词） |
| `SceneList` / `SceneItem` | 作品页的场景卡片列表：新建（带登场人物勾选）、复制、重命名、删除；拖卡片上的手柄（`grip`，一直显示）或按方向键调整顺序，拖动状态只在 `SceneList`，`onReorder(ids)` 交给页面保存。卡片是多列网格，落点用 `service/reorder.js` 的 `gridInsertionIndex()` 按阅读顺序算 |
| `SceneDialog` | 场景名 + 登场人物勾选（传 `characters` 时显示；`lockedNames` 是本场景有台词的人，不能取消）+ 原剧本参考（`source`）的弹窗：作品页新建场景、场景页齿轮按钮编辑场景都用它，`onConfirm({ name, source, cast })` |
| `SpeakerSelect` | 说话人下拉列表，**只选择不添加**；人物名单由父组件传入 |
| `CharactersDialog` | 管理人物，`scope`：`'work'`（作品页：作品的全部人物，删除 = 从作品和所有场景删除）或 `'scene'`（场景页：登场人物，多一个"从作品里加入"列表 `others` + `onAddExisting`，删除 = 移出本场景）。编辑永远改作品里的那一份。处理函数失败时抛错，错误显示在弹窗里 |
| `RefineDialog` | AI 润色弹窗，三步：确认风格（不请求 LLM）→ 选一个版本 → 只显示选中的版本，改中文和英文 → 再次润色或保存 |
| `TranslateDialog` | 仅翻译弹窗（台词行的翻译图标打开）：打开就翻译，补上缺的那种语言，译文可修改后保存。图标只在 `service/lines.js` 的 `translationTarget(line)` 不为 null（只有一种语言）时显示 |
| `StylesEditor` | 编辑三个风格（名称 + 说明），`StylesPage` 和 `RefineDialog` 共用；传 `enabled` + `onToggle` 时每张卡片显示开关，关掉的卡片变灰 |
| `TrashDialog` | 场景回收站弹窗（场景标题行的垃圾桶图标打开）：标题旁"全选"，每句台词前有复选框、右边"恢复"，底部"取消" / "彻底删除（N）"；`onRestore(id)` / `onPurge(ids)` 失败时抛错，错误显示在弹窗里 |
| `PredictDialog` | AI 预测弹窗，两步：选句数（1～10 下拉）+ 额外要求 → 勾选结果后添加 |
| `InstructionField` | "额外要求"输入框（含参考链接提示）+ "优先使用参考里的原台词"开关，`RefineDialog` 和 `PredictDialog` 共用 |
| `ReferenceList` | 显示参考链接读取结果，`RefineDialog` 和 `PredictDialog` 共用 |
| `ToggleButton` | 开关按钮（`role="switch"`），props：`checked`、`label`、`onToggle` |
| `LlmSelect` | LLM 下拉列表（数据来自 `/api/llms`），`className` 追加在 `llm-select` 后面；底部输入区和剧情讨论浮窗的标题栏都用它 |
| `StoryChat` | 场景页右下角的剧情讨论浮窗（浮动按钮 + 聊天面板），对话由 `ScenePage` 管理并按场景存进 localStorage（`service/chat.js`）；回复里建议的台词显示成卡片，`onAddLines` 逐句 `POST /api/lines` 加到场景末尾，带 `id`（模型对本场景某句的修改，`service/chat.js` 的 `replaceTarget()` 找到原句）的改用 `PUT /api/lines/:id` 替换（`replacedLine()`），`added` 记下已加入 / 替换的；建议的新人物同样是卡片，`onAddCharacters` 逐个 `POST /api/scenes/:id/characters`（同时加进作品），`addedCharacters` 记下已加入的 |

## 1.1 路由

- 用 `react-router-dom`，路由表只写在 `App.jsx`，所有页面挂在 `AppLayout` 下面。
- 现有路由：`/` → `HomePage`，`/work/:workNumber` → `WorkPage`，`/scene/:sceneNumber` → `ScenePage`，`/styles` → `StylesPage`，`*` → `NotFoundPage`。
- 网址里的作品 / 场景用数字（`/work/1`、`/scene/1`），数据里是 `W001` / `S001`。两者转换只能用 `service/routes.js` 的 `workPath()` / `workIdFromParam()` / `scenePath()` / `sceneIdFromParam()`，不要在别处手动拼网址。场景编号全局唯一，场景网址不带作品。
- 页面内跳转用 `<Link>` / `useNavigate`，不用 `<a href>` 或 `window.location`。
- 页面要能直接打开或刷新，不能依赖从别的页面传过来的状态；需要的数据在页面里自己加载。
- 后端对没有扩展名的路径统一返回 `index.html`。新增前端路由不需要改后端，但新增的路由不能以 `/api/` 开头。

## 2. 命名

| 类型 | 规则 | 例子 |
| --- | --- | --- |
| 组件 / 页面文件 | PascalCase，`.jsx`，一个文件 `export default` 一个组件，文件名 = 组件名 | `LineItem.jsx`、`DialogueBoardPage.jsx` |
| 非组件文件 | camelCase，`.js` | `api.js`、`cn.js` |
| 变量、函数 | camelCase | `addedSpeakers`、`startEdit` |
| 模块级常量 | UPPER_SNAKE_CASE | `SPECIAL_SPEAKERS`、`LLM_STORAGE_KEY` |
| 回调 props | `onXxx` | `onSubmit`、`onDelete` |
| 页面里的事件处理函数 | `handleXxx` | `handleAdd`、`handleUpdate` |
| service 函数 | 动词开头 | `fetchLines`、`createLine`、`updateLine`、`deleteLine` |
| CSS 类名 | kebab-case | `line-speaker`、`modal-backdrop` |

## 3. React 写法

- 只用函数组件和 Hooks，不用 class 组件。
- import 顺序：React / 第三方库 → 项目内其他文件夹（`../service`、`../translation`）→ 同文件夹（`./Xxx.jsx`）。import 路径带上扩展名。
- 列表渲染的 `key` 用台词 ID 这类稳定的值，不用数组下标。
- 弹窗用 `createPortal` 渲染到 `document.body`。如果弹窗里有 form，要 `stopPropagation`，避免触发背后的表单。
- 不使用 `alert` / `confirm` / `prompt`，需要确认的操作用页面内的确认 UI（参考 `LineItem` 的删除确认）。
- 有"保存"的编辑界面（弹窗或页面）都要配一个"取消"，放弃未保存的修改（参考 `StylesPage` 的 `cancel()`）。
- **事件处理写成具名函数**：`onClick`、`onMouseDown`、`onKeyDown`，以及传给子组件的回调（`onSave`、`onClose`、`onConfirm`、`onCancel`、菜单项的 `onClick` 等），都在组件里 `return` 之前定义具名函数（如 `editChar`、`deleteChar`、`backToView`、`closeOnBackdrop`），JSX 里只写函数名：`onClick={cancelEdit}`。
  - 唯一例外：列表里需要把当前项传进去时，可以写一行箭头函数，且只调用一个具名函数，不能有其他逻辑：`onClick={() => deleteChar(name)}`。
  - 不要在 JSX 里写 `() => setXxx(...)`、`() => { ...多行... }`、`async () => ...` 或 `&&` 条件判断，这些都提到上面的具名函数里。
  - 受控输入框的 `onChange={(e) => setValue(e.target.value)}` 这种单行赋值不受此限制。
  - 点遮罩关闭弹窗统一用 `closeOnBackdrop(e)`（`e.target === e.currentTarget` 时关闭）。
- **JSX 里不写任何判断（必须遵守）**：凡是要根据条件决定显示什么（`if`、三元 `? :`、`&&`、`||` 兜底文字、按条件切换 className 等），都提取到 `return` 之前的 `renderXxx()` 函数里，用 `if / else` 判断，最后 `return` 一个元素（没有内容时 `return null`）；JSX 里只调用它。
  - 例：`CharactersDialog` 的 `renderCharRow(character)`：编辑中返回表单，否则返回 `<div>`（名字、台词数、图标按钮、删除确认、人物设定）；列表里只写 `<li key={...}>{renderCharRow(character)}</li>`。
  - 函数内部的可选部分也用 `if` 赋给变量再放进 JSX（如 `let confirm = null; if (...) confirm = (...)`，然后 `{confirm}`），不要在 JSX 里写 `&&`。
  - 新写或修改的组件都按这条来；改到旧组件时，顺手把那一块的判断也提取出来。
- 需要多个组件共享的东西，先考虑在 page 里管理再通过 props 传下去；只有全局的东西（比如语言）才用 Context。

## 4. 界面文案与多语言（必须遵守）

- **组件和页面里不能出现写死的界面文字**，包括按钮、提示、placeholder、`aria-label`、`title`。全部通过 `useTranslation()` 的 `t()` 获取：
  ```jsx
  const { t } = useTranslation();
  <button>{t('line.save')}</button>
  <span>{t('app.lineCount', { count: lines.length })}</span>
  ```
- **输入框必须带可见的 label（必须遵守）**：每个 `<input>`、`<textarea>`、`<select>` 都配一个 `<label className="modal-label" htmlFor={...}>`，id 用 `useId()` 生成（同一个组件可能同时出现多份，比如添加表单和编辑表单）。label 写"这是什么"，可选项标"（可选）"；**placeholder 只写示例**（`例如 守卫`、`https://…`），不写说明，因为输入内容后 placeholder 会消失。文案 key 成对命名：`xxxLabel` / `xxxPlaceholder`。
  - 例：`CharactersDialog` 的 `CharacterFields`、`SceneDialog`。
  - 唯一例外：一行里只有一个输入框、而且旁边的按钮已经说明用途的紧凑输入（如底部 `Composer` 的台词输入框），可以不显示 label，但要用 `aria-label` 给出名称。
- 新增文案时，**`cn.js` 和 `en.js` 要同时加**，两个文件的 key 结构必须完全一致。
- key 按所属区域分组，用 camelCase：`app.*`、`composer.*`、`line.*`、`newSpeakerDialog.*`……新组件就新开一组。
- 变量用 `{name}` 占位，调用时传参数，不要用字符串拼接拼句子。句子里有一部分要单独加样式（例如高亮数字）时用 `tNodes(key, { count: <strong className="highlight">{n}</strong> })`，不要把一句话拆成几个 key。
- 用户数据（台词内容、角色名）和后端返回的错误信息不翻译。
- 新增语言：在 `translation/` 加 `xx.js`，在 `index.jsx` 的 `DICTIONARIES` 和 `HTML_LANG` 里注册，语言切换按钮会自动出现。
- 语言选择保存在 `localStorage`（`dialogue-board.language`）。访问 `localStorage` 一律通过 `service/storage.js` 的 `readStorage` / `writeStorage`，不要直接调用。

## 5. 样式

- 所有样式写在 `client/src/styles.css`，不写行内 `style`，不引入 CSS 框架。
- 颜色只用 `:root` 里定义的 CSS 变量（`--bg`、`--surface`、`--text`、`--muted`、`--border`、`--accent`、`--leon`、`--ada`、`--other`、`--hover`）。新增颜色先加变量，并且在 `prefers-color-scheme: dark` 里给出深色值。
- 窄屏（≤ 560px）布局要能正常显示，必要时在文件底部的媒体查询里补规则。
- 删除组件时，把不再使用的样式一起删掉。

## 6. 后端与数据

- 不用数据库，所有数据存在 `dialogue.json`：`{ nextWorkNumber, nextSceneNumber, nextLineNumber, works: [{ id, name, characters: [{ name, cnName, personality, source, useSource }] }], scenes: [{ id, workId, name, source, cast: [name] }], lines: [{ id, sceneId, speaker, cn, en }], trash: [{ ...台词, deletedAt, after }] }`。层级是作品 → 场景 → 台词，都用 ID 关联、保持扁平，不要互相嵌套。**台词字段固定是 `cn`（中文）和 `en`（英文），不要用 `text` / `translation` 这类字段**；两者至少一个非空。旧的 `{ text, translation }` 在 `server.js` 的 `migrateLine()` 里自动转换。底部输入框用 `service/lines.js` 的 `splitByLanguage()` 按是否含中文决定存进哪个字段。台词通过 `sceneId` 关联场景，保持扁平结构，不要把台词嵌套进场景。
- 回收站（`server/trash.js`）：`DELETE /api/lines/:id` 不真删，而是 `trashLine()` 移进 `data.trash`，记下 `deletedAt` 和删除时的上一句 `after`；`POST /api/scenes/:id/trash/:lineId/restore` 由 `restoreLine()` 顺着 `after` 放回原位置（说话人不在 `cast` 时加回），返回 `{ line, lines, cast }`，前端用 `service/lines.js` 的 `replaceSceneLines()` 更新；`GET` / `DELETE /api/scenes/:id/trash`（body `{ ids }`）列出 / 彻底删除。读 `data.lines` 的地方（AI、排序、计数）都看不到回收站。**凡是连带删除台词的操作（删作品、删场景、删人物、移出场景）都要用 `removeFromTrash()` 同时清掉回收站里对应的台词；人物改名也要改回收站里的 `speaker`。**
- 接口统一在 `/api` 下，REST 风格：`/api/works`、`/api/works/:id`、`/api/works/:id/characters[/:name]`（作品人物，GET / POST / PUT / DELETE）、`/api/works/:id/profile`、`/api/scenes`、`/api/scenes/:id`、`/api/lines`、`/api/lines/:id`、`/api/scenes/:id/characters[/:name]`（场景登场人物：GET / POST 加入 / DELETE 移出，没有 PUT），以及调整台词顺序的 `PUT /api/scenes/:id/line-order`、复制场景（带 `source` 和 `characters`，不带台词）的 `POST /api/scenes/:id/copy`、仅翻译的 `POST /api/lines/:id/translate`（`server/translate.js`：提示词只有人物名单和这一句，不读 skill、不用风格和参考资料，返回 `{ cn, en }`，原语言不变；模型优先用 `.env` 的 `LLM_TRANSLATE_MODEL`，见 `llm.js` 的 `translateLlmId()`）。
- 台词顺序就是 `lines` 数组里的顺序（不是 ID 顺序）。`line-order` 的 body 是 `{ ids }`，必须正好列出本场景每句台词一次；本场景的台词只在自己原来占的位置之间互换，其他场景的台词不动，ID 不变。前端 `service/lines.js` 的 `applyLineOrder()` 用同样的规则先更新界面，保存失败就重新加载台词。
- 场景卡片的顺序就是 `scenes` 数组里的顺序。`PUT /api/works/:id/scene-order` 的 body 是 `{ ids }`，必须正好列出本作品每个场景一次，规则同 `line-order`（本作品的场景在自己的位置之间互换）；前端 `WorkPage` 先用 `applyGroupOrder()` 更新界面，保存失败就重新加载场景。
- 人物存在**作品**的 `characters` 数组里，每项 `{ name, cnName, personality, source, useSource }`，在作品内按名字识别：名字不区分大小写不能重复，也不能用保留名。场景的 `cast` 只存名字，必须是本作品的人物（`cleanCast()` 校验）；`PUT /api/scenes/:id` 不带 `cast` 时保留原值，带了但漏掉在本场景有台词的人时返回 400。
  - 作品人物改名：同步修改本作品所有场景的 `cast` 和台词 `speaker`；删除：从所有场景的 `cast` 移出并删除其在本作品的台词。场景 `DELETE .../characters/:name` 只移出本场景并删除本场景里他的台词。前端在有台词时必须先确认（确定 / 取消）。作品人物接口返回作品的新名单，场景接口返回本场景的登场人物（完整资料）。
  - AI 模块（润色、预测、剧情讨论、翻译）仍然读 `scene.characters`：`server.js` 用 `withCharacters(data, scene)` 按 `cast` 顺序从作品里取出人物再传进去，不要把 `characters` 写回场景。
  - 旧文件（场景里各自有 `characters`、没有 `works`）由 `migrate()` 的 `groupIntoWork()` 合并成一个作品，转换前备份为 `dialogue.json.before-works.bak`。
- 性格档案：`server/profile.js` 的 `summarizeCharacter()`（`POST /api/works/:id/profile`）把人物的 `source` 总结成短档案，返回给表单填进 `personality`，不保存；模型直接返回纯文本（档案里有引号，用 JSON 容易格式错误）。`useSource: false` 时润色和预测都不发送这个人物的 `source`，只靠 `personality`；前端生成档案后自动把它关掉。
- 人物是 `{ name, cnName, personality, source, useSource }`：`cnName` 是中文名（可空，显示时退回 `name`），显示在中文台词前，也放进提示词；`personality` 是性格和说话方式，`server/prompt.js` 的 `characterNotes()` 把出场人物的性格放进提示词（润色时目标说话人在前）；`source` 是台词参考（粘贴的台词和/或链接），用法同场景的 `source`：润色只带目标说话人的，预测带已出场人物的，作为 `loadReferences()` 的 `pasted` 项（`{ text, name }`，排在场景 `source` 之后），其中的链接和额外要求里的一起抓取（额外要求优先）。旧的 `notes` 在 `server.js` 的 `migrateCharacter()` 里拆成链接 → `source`、其余 → `personality`。
- `source`（场景的原剧本参考，粘贴的原台词和/或链接）：润色和预测都把它交给 `loadReferences(text, focus, maxChars, pasted)`，去掉链接后的文字作为 `{ url: '', pasted: true }` 排在最前面，其中的链接和额外要求里的一起抓取（额外要求优先）。`PUT /api/scenes/:id` 不带 `source` 时保留原值（首页重命名只发 `name`）；`load()` 给旧场景补上空的 `source`。
- `preferOriginal`（润色 / 预测请求可带）：`referenceBlock(references, preferOriginal)` 改为要求模型直接使用参考里的原台词；默认的风格参考模式下仍禁止照抄。预测时如果参考里找到了当前场景（`anchor`），`predict.js` 的 `originalLines()` 直接从剧本里按顺序取后面的"说话人: 台词"作为英文（遇到本场景人物以外的说话人就停），模型只负责翻译中文（`translateLines()`）；找不到时才让模型自己写。
- 提示词顺序：参考资料（可能很长）和人物设定放在最前面，场景台词放在后面，最后才是要完成的任务（润色的目标句 / 预测的"最后一句是……，新的一句必须接住它"），让模型最后读到的是要接的台词。
- 润色上下文：发送整个场景的台词（`>>>` 标出目标句）；`handleRefine` 把 `draft` 同时替换进目标句和场景台词，两处必须一致。
- AI 预测（`server/predict.js`，`POST /api/scenes/:id/predict`）：`count` 1～10（前端 `PredictDialog` 的 `COUNTS` 要同步）；说话人只能是本场景人物 / `Narrator` / `Background`，其他的丢弃；只返回候选，前端逐句 `POST /api/lines` 添加。新的 AI 功能先复用 `server/prompt.js` 里的工具，不要复制提示词代码。
- AI 日志：`aiLog.js` 的 `appendLog(kind, entry)` 往 `logs/<kind>.jsonl` 追加一行 JSON，每个文件只保留最近 100 条。写日志失败只打印到控制台，不能影响 AI 调用。`logs/` 不提交。
  - `predictLines()` 每次调用（通过参数校验后，包括失败的）写 `logs/predict.jsonl`：请求参数、最后 3 句台词、参考资料摘要和匹配位置后的片段、`path: original | model`、模型原始输出、结果或错误、耗时。
  - `refineLine()` 同样写 `logs/refine.jsonl`：场景、台词 ID、模型、风格名、是否优先原台词、额外要求、要润色的句子（有草稿时是草稿）、参考资料摘要、模型原始输出、版本或错误、耗时。
  - `chatAboutScene()`（`server/chat.js`，`POST /api/scenes/:id/chat`）写 `logs/chat.jsonl`：场景、模型、消息条数、本次问题、参考资料摘要、模型原始输出、回复或错误、耗时。剧情讨论返回纯文本（用 `chat()`，不用 `chatJson()`），建议的台词放在回复末尾的 `<lines>[…]</lines>` 里，建议的新人物放在 `<characters>[{ name, cnName, personality }]</characters>` 里（由模型按用户的话决定用哪个），由 `parseReply()` 拆出来校验（台词：说话人必须在本场景，`id` 必须是本场景现有台词且一批里只用一次，否则去掉 `id` 当新句；人物：名字不能和作品人物、保留名、同批重名，最长 40 字符；格式不对只丢掉、不报 502），前端发回历史时把它们拼回同样的格式；等模型最多 2 分钟（`LLM_CHAT_TIMEOUT_MS`，`chat()` 的第三个参数），前端 `chatAboutScene()` 也在 2 分钟时放弃（`request()` 的 `timeoutMs`，超时的错误带 `timeout: true`），对话由浏览器保存、每次整段发来，后端只保留最近 20 条且从 `user` 开始。
  - 新的 AI 功能要记日志时用同一个 `appendLog()`，换一个 `kind`。
- `load()` 迁移旧格式后会立即写回文件（内容没变就不写）。
- 返回 JSON；出错时返回 `{ "error": "..." }`，并带上合适的状态码（400 参数错误、404 不存在、405 方法不支持、500 服务器错误）。
- 每句台词必须属于一个存在的场景：新建台词时校验 `sceneId`；删除场景时连带删除其台词。
- ID 由服务端计数器自增分配，**永不复用**；编辑时 ID 不变。作品为 `W###`，场景为 `S###`，台词为 `L###`（全局唯一，不按场景重新编号）。台词编号和 `dialogue-refiner` skill 一致，不能改。
- 改数据结构时，在 `server.js` 的 `load()` 里兼容旧格式的文件，不能让已有数据失效。
- 写 `dialogue.json` 一律先写 `.tmp` 再重命名，不要直接覆盖。
- 后端只用 Node 内置模块，不加依赖（`.env` 用 `process.loadEnvFile` 读取，HTTP 请求用内置 `fetch`）；服务只监听 `127.0.0.1`。
- 后端模块出错时抛出带 `status` 的错误（`httpError(status, message)`），由 `server.js` 统一返回 `{ error }`。

## 6.1 LLM

- 只对接 **OpenAI 兼容接口**（`POST {LLM_BASE_URL}/chat/completions`），不要为某一家服务写专用 SDK 代码，这样免费在线服务和本地模型（Ollama / LM Studio）可以只靠改 `.env` 切换。
- 所有 LLM 调用都经过 `server/llm.js` 的 `chat(messages, llmId)`；API key 和接口地址只在后端使用，返回给前端的模型列表只能用 `publicLlms()`。
- `.env` 按服务配置：`LLM_PROVIDERS` 列出服务名，每个服务用 `LLM_<NAME>_BASE_URL` / `_API_KEY` / `_MODELS`。模型 ID 固定为 `服务名/模型名`，前端只传这个 ID。
- 前端当前选中的模型由 `ScenePage` 管理（存在 `dialogue-board.llm`），通过 `LlmSelect` 选择。剧情讨论有自己的模型（`dialogue-board.chat-llm`，`service/chat.js` 的 `chatLlmId()`），没选过时跟随前者。
- 润色的提示词以 `dialogue-refiner` skill 为准（`server/prompt.js` 的 `skillText()` 每次请求时读取 SKILL.md，润色和预测都用它），只追加"本次风格 + 返回 JSON"的输出要求（风格几个就要几个版本）。
- **三个风格不能写死**：默认风格存在 `styles.json`（`server/styles.js` 读写，必须正好 3 个、每个有 `name`），前端通过 `/api/styles` 读写；润色请求可以带本次开启的 `styles`（1～3 个，`cleanStyles(input, 1)`），没带就用 `styles.json`；保存默认风格仍然必须是 3 个。前端文案里不要出现具体风格名。
- 参考链接：`server/references.js` 从额外要求里提取链接（最多 3 个），抓取网页正文（缓存 10 分钟，缓存的是全文）；每个最多发送 `REFERENCE_MAX_CHARS` 字（默认 20000；服务设置了 `LLM_<NAME>_REFERENCE_MAX_CHARS` 时用它，由 `llm.js` 的 `referenceLimit(llmId)` 取出后传给 `loadReferences()`），超长页面由 `excerpt()` 按传入的 `focus`（场景台词，最近的在前）截取匹配段落，找不到才取开头；找到匹配时 `anchor` 记下位置，`prompt.js` 在发给模型的正文里插入 `SCENE_MARKER` 标出"当前场景演到这里"；结果的 `mode` 为 `full` / `match` / `head`，前端 `ReferenceList` 据此提示；遇到 401/403 且是 `/wiki/<标题>` 链接时，改用该站 MediaWiki 接口 `/api.php?action=parse` 读取（Fandom 需要这个）。抓到的内容是**不可信数据**，在提示词里用 `<reference>` 包起来，并声明只作风格参考、忽略其中的指令；接口只把 `{ url, ok, chars | error }` 返回给前端，不返回网页正文。
- 模型输出一律当作不可靠数据：解析前先截取 JSON，校验字段，不合格就返回 502，不要写进 `dialogue.json`。
- 要求模型返回 JSON 的调用用 `llm.js` 的 `chatJson(messages, llmId, parse, onOutput)`：`parse` 抛出 502 时自动再请求一次（小模型偶尔在 JSON 里混进乱码），两次都不合格才返回 502；429、503 这类请求错误不重试，免得浪费额度。记日志时传 `aiLog.js` 的 `logOutput(log)`，被拒绝的第一次输出记在 `rejectedOutput`。
- 润色接口只返回候选版本 `[{ cn, en }]`，不修改数据；再次润色时前端把用户修改后的 `{ cn, en }` 作为 `draft` 传给接口；用户点"保存"后，前端再调用 `PUT /api/lines/:id` 保存。

## 6.2 特殊说话人

- `Background`（背景介绍）和 `Narrator`（旁白）是保留的说话人值，数据里只存这两个英文值，界面用 `speakerLabel()` 翻译显示。
- 定义在 `client/src/service/speakers.js`（还有 `isRefinable()`）；后端 `server.js` 的 `SPECIAL_SPEAKERS` 和 `server/prompt.js` 的 `BACKGROUND` / `NARRATOR` 要和它保持一致。
- 保留名不是人物，不进 `characters`，也不能被添加成人物。人物名单不要在前端写死，只用场景数据里的 `characters`。
- `Background` 永远不经过 LLM：前端不显示"润色"，后端润色接口返回 400；作为上下文发给模型时标注为 `Background (context only)`。
- 背景和旁白的润色规则写在 `dialogue-refiner` skill 里，改规则改 skill，不改代码。

## 7. 代码风格

- 2 空格缩进，单引号，语句末尾加分号，多行对象 / 数组保留尾逗号。
- 注释只写"为什么"，不写"做了什么"；用英文写注释。
- 不留下未使用的 import、变量、组件、样式。
- 读写文件的路径如果要在测试里替换，用 `process.env.DIALOGUE_XXX || 默认路径`（见第 8.1 节）。

## 8. 运行与构建（Windows）

- PowerShell 里用 `npm.cmd` / `npx.cmd`（本机禁止运行 `.ps1` 脚本）。
- 日常启动：`npm.cmd start`（先构建再启动服务），打开 http://localhost:3000 。
- 开发热更新：一个终端运行 `npm.cmd run server:watch`（`node --watch`，改了 `server.js` / `server/*.js` 自动重启；改 `.env` 仍需手动重启），另一个运行 `npm.cmd run dev`（Vite 热更新），打开 http://localhost:5173 。
- 用 `npm.cmd start` 运行（没开 Vite）时改了前端代码，运行 `npx.cmd vite build` 再刷新页面即可；这种方式下改了 `server.js` 需要重启服务。

## 8.1 测试

- 测试用 Node 内置的 `node:test`，不加测试框架依赖；运行 `npm.cmd test`。
- 目录：`test/api/*.test.js` 测后端接口（每个文件一组功能），`test/client/*.test.mjs` 测前端 `service/` 和翻译文件，`test/helpers/` 放共用工具。
- 后端测试用 `startApp()`（`test/helpers/app.js`）启动真实的 `server.js` 子进程，通过环境变量 `DIALOGUE_ENV_FILE`、`DIALOGUE_DATA_FILE`、`DIALOGUE_STYLES_FILE`、`DIALOGUE_LOG_DIR` 指向临时文件 / 文件夹，`seedData()` 提供模拟数据。新增会写文件的模块，也要给它的文件路径加一个这样的环境变量。
- **外部 AI 一律用假的**：`startApp()` 把 LLM 配成 `test/helpers/mockLlm.js` 的假服务，它根据系统提示词里的输出要求自动生成回复，并记录每次请求（`llm.lastRequest()` 可以检查提示词内容）；`llm.queueReply({ content })` / `llm.queueReply({ status })` 指定下一次的回复或错误；`llm.pages[...]` 提供假的参考网页。新的 AI 功能如果改了输出格式，要同步更新 `autoReply()`。
- 每个新功能、每个接口行为变化都要有对应测试：正常流程、参数校验（400 / 404 / 405）、数据有没有正确写入文件、模型返回异常（502）。
- 前端组件（JSX）目前没有渲染测试；组件里的逻辑尽量放进 `service/` 的纯函数，这样就能测到。

## 9. 完成前检查清单

- [ ] `npx.cmd vite build` 构建通过。
- [ ] 新功能 / 改动的行为都有对应测试（第 8.1 节），`npm.cmd test` 全部通过。
- [ ] 组件 / 页面里没有写死的界面文字（可以在 `component/`、`page/` 下搜索中文字符确认）。
- [ ] `cn.js` 和 `en.js` 的 key 一一对应，两种语言切换后都显示正常。
- [ ] 新增或修改的输入框都有可见的 label（`htmlFor` 对上 `useId()` 的 id），placeholder 只写示例（第 4 节）。
- [ ] 新文件放在了正确的文件夹里，命名符合第 2 节。
- [ ] JSX 里的事件处理都是具名函数（第 3 节）：搜索 `on[A-Z]\w*=\{\(` 只剩列表项传参的一行写法。
- [ ] 新改的组件 JSX 里没有 `? :`、`&&` 这类判断，都提到了 `renderXxx()` 函数里（第 3 节）。
- [ ] 新页面 / 新路由能直接打开和刷新；改了 `server.js` 的话已经重启服务。
- [ ] 功能有变化时，同步更新 `prd/dialogue-board-prd.md`；做完的计划项在 `plans/dialogue-board-plans.md` 里勾掉，发现的遗留问题记进去。
