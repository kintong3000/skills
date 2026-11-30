# skills

我的 Agent Skills 仓库：放我自己写的 skill，也放从其他仓库同步来的 skill。

用 [`skills` CLI](https://github.com/vercel-labs/skills) 安装，安装时按分类选择需要的 skill，之后可以一键更新。

## 安装

```bash
# 交互式安装：按分类列出所有 skill，空格勾选，勾选分类标题 = 整组全选
npx skills@latest add kintong3000/skills

# 只列出，不安装
npx skills@latest add kintong3000/skills --list

# 只安装某个 skill
npx skills@latest add kintong3000/skills --skill=git-commit

# 全部 skill 安装到全局（只装给本机检测到的 agent），不弹任何提示
npx skills@latest add kintong3000/skills --skill '*' -g -y
```

## 更新

```bash
npx skills@latest check      # 查看哪些 skill 有更新
npx skills@latest update     # 更新全部
npx skills@latest update -g  # 只更新全局安装的
```

不管是我自己的 skill 还是同步来的第三方 skill，都统一从这个仓库更新。

## 仓库结构

```
.
├── skills/
│   ├── <分类>/<skill>/SKILL.md     我自己的 skill（手写）
│   └── <分类>/<skill>/SKILL.md     第三方 skill（脚本同步，不要手改）
├── upstream.json                  要同步哪些第三方 skill（手写）
├── upstream.example.json          upstream.json 的写法示例
├── upstream.lock.json             自动生成：每个第三方 skill 来自哪个 commit
├── licenses/                      自动生成：第三方仓库的 LICENSE
├── .claude-plugin/marketplace.json  自动生成：安装列表的分类
├── scripts/
│   ├── sync-upstream.mjs          同步第三方 skill
│   └── gen-marketplace.mjs        按目录生成 marketplace.json
└── .github/workflows/
    ├── sync-upstream.yml          每周同步第三方 skill，有更新就开 PR
    └── gen-marketplace.yml        skills/ 有改动时重新生成 marketplace.json
```

**手写的只有两样：`skills/` 下自己的 skill，以及 `upstream.json`。** 其他文件都是自动生成的。

## 新增自己的 skill

1. 建目录 `skills/<分类>/<skill 名>/`，分类名就是安装列表里的分组（`dev` → "Dev"，`matt-engineering` → "Matt Engineering"）。
2. 在里面写 `SKILL.md`，frontmatter 必须有 `name` 和 `description`，并且 `name` 要和目录名一致：

   ```markdown
   ---
   name: my-skill
   description: 这个 skill 做什么，什么时候该用它。
   ---

   # My Skill

   给 agent 的指令……
   ```

3. 提交并 push。`marketplace.json` 由 GitHub Action 自动更新，也可以在本地运行 `node scripts/gen-marketplace.mjs`。

规则：

- skill 目录要**自包含**，它用到的文件都放在自己的目录里。
- **不要用软链接。** 指向 skill 目录外的软链接在安装时会被跳过。
- 整个仓库内 skill 名不能重复。
- `experimental/`、`deprecated/`，以及 `_` 或 `.` 开头的分类目录不会写进分类清单。这些 skill 仍然能安装，但在列表里会归到 "Other"。

## 同步第三方 skill：`upstream.json`

### 字段

```json
{
  "sources": [
    {
      "repo": "owner/repo",
      "ref": "main",
      "category": "分类名",
      "skills": "*",
      "path": "skills",
      "exclude": ["skills/in-progress", "some-skill"]
    }
  ]
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `repo` | ✅ | GitHub 仓库，格式 `owner/repo` |
| `category` | ✅ | 同步到 `skills/<category>/` 下，也是安装列表里的分组名 |
| `skills` | ✅ | `"*"` = 自动发现全部 skill；或者写成路径数组，例如 `["skills/engineering/tdd"]` |
| `ref` | | 分支或 tag，默认 `main`。写 tag 可以固定版本，例如 `"v1.2.0"` |
| `path` | | 只在这个子目录下找 skill（只对 `"*"` 有效），不写则搜索整个仓库 |
| `exclude` | | 排除规则：带 `/` 的按**路径**排除，例如 `"skills/in-progress"`；不带 `/` 的按 **skill 名**排除，例如 `"ask-matt"` |

### `"*"` 怎么找 skill

- 有 `SKILL.md` 的目录就是一个 skill，不再往它下面找。最多往下找 4 层。
- 跳过 `.` 开头的目录和 `node_modules`。
- 跳过上游标了 `metadata.internal: true` 的 skill。
- 目标目录名取自 `SKILL.md` 里的 `name`。

### 重名处理

整个仓库内 skill 名必须唯一，否则 CLI 安装时会互相覆盖。遇到重名时，同步脚本会**自动改名**：

- **自己的 skill 永远保留原名。**
- **第三方 skill 只要发生重名，所有重名的第三方 skill 都改名为 `<仓库作者>-<原名>`**，不管和谁冲突（自己的 skill，或者其他第三方 skill）。例如 `mattpocock/skills` 和 `emilkowalski/skills` 都有 `prototype`，结果是 `mattpocock-prototype` 和 `emilkowalski-prototype`。
- 结果和 `upstream.json` 里的顺序无关。
- 改名会同步改写该 skill 的 `SKILL.md` 里的 `name`，并在 `upstream.lock.json` 里记录 `renamedFrom`。
- 改名后仍然冲突时（例如同一个作者有两个同名 skill），同步会中止，这时需要用 `exclude` 排除其中一个。

注意：

- 只改了 frontmatter 里的 `name`，skill 正文里提到的旧名字（例如「运行 `/prototype`」）不会改。
- 已经发布的 skill 一旦因为新的重名被改名，已经安装了它的用户下次 `update` 时可能找不到它（CLI 按名字匹配），需要重新安装新名字。

### 常见写法

完整示例见 [`upstream.example.json`](upstream.example.json)。

**同步整个仓库，排除部分目录：**

```json
{ "repo": "mattpocock/skills", "category": "matt-pocock", "skills": "*",
  "path": "skills", "exclude": ["skills/in-progress", "skills/deprecated"] }
```

**保留上游的分类：** 同一个仓库写多条，每条用不同的 `path` 和 `category`：

```json
{ "repo": "mattpocock/skills", "category": "matt-engineering",  "skills": "*", "path": "skills/engineering" },
{ "repo": "mattpocock/skills", "category": "matt-productivity", "skills": "*", "path": "skills/productivity" }
```

**只要其中几个：**

```json
{ "repo": "anthropics/skills", "category": "anthropic",
  "skills": ["skills/skill-creator", "skills/frontend-design"] }
```

### 运行同步

```bash
node scripts/sync-upstream.mjs
```

输出里 `↻` 表示有更新，`=` 表示没有变化，`✗ 已移除` 表示已经不在 `upstream.json` 里的 skill 被删除了。

GitHub Action 也会自动运行同步：每周一 02:00 UTC、push 到 main 时改动了 `upstream.json`，或者在 Actions 页面手动触发。有变化就开一个 PR 并**立即自动合并**（squash），PR 只用来留记录。

### 安全机制

- **先检查，后写入。** 只要有一个错误（clone 失败、找不到 skill、改名后仍然重名、路径冲突），整个同步就会中止，仓库不会被改动。
- **不会覆盖自己的 skill。** 如果目标目录已经存在，并且不在 `upstream.lock.json` 里，同步会拒绝覆盖。
- **跳过上游的软链接**，并打印警告。

### 注意事项

- **不要手改同步来的目录**，下次同步会被覆盖。想改的话，复制到自己的分类下并改名，再从 `upstream.json` 里删掉原来那一项。
- **许可证。** 重新分发前先确认上游允许。上游根目录的 LICENSE 会被复制到 `licenses/`。有些仓库的 skill 各自带许可证，而且不一定都是开源的，例如 `anthropics/skills` 里的 docx、pdf、pptx、xlsx。这类仓库用路径列表挑选，不要用 `"*"`。
- **注意依赖。** 有的 skill 会调用另一个 skill，例如 `grill-me` 会调用 `grilling`，要把它们一起同步。
- **`"*"` 会自动带入上游新增的 skill。** 同步 PR 会自动合并，可以事后在 PR 列表里查看 diff。
- **`upstream.lock.json` 必须提交。** 丢失后同步会拒绝覆盖已有目录。修复方法：删掉同步来的目录，再运行一次同步。

## GitHub Actions

| Workflow | 触发 | 作用 |
|---|---|---|
| `sync-upstream.yml` | 每周一 02:00 UTC / 改动 `upstream.json` / 手动 | 同步第三方 skill，有变化就开 PR 并自动合并 |
| `gen-marketplace.yml` | push 时改动了 `skills/**` | 重新生成 `marketplace.json`，有变化就自动提交 |

要让同步 Action 能开 PR 并合并，需要在仓库设置里打开：**Settings → Actions → General → Workflow permissions 选 Read and write，并勾选 Allow GitHub Actions to create and approve pull requests**。如果 main 开了分支保护（要求审核或状态检查），自动合并会失败，需要放宽保护规则。

## 常见问题

**新加的 skill 在安装列表里落到了 "Other"？**
`marketplace.json` 没有更新。等 `gen-marketplace` Action 跑完，或者在本地运行 `node scripts/gen-marketplace.mjs`。

**同步报「已存在且不是同步来的，拒绝覆盖」？**
目标路径上已经有一个 skill：可能是你自己的，也可能是 `upstream.lock.json` 丢失了。换一个 `category`，或者按上面的方法修复 lock。

**安装时提示会覆盖已有的 skill？**
你的机器上已经有一个同名 skill。可以不选它，也可以用 `--rename` 改个名字再安装。
