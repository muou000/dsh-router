# 本地 Agent Skills

本目录存放从外部仓库安装到本工作区的 agent skills，DeepSeek Harness（DSH）会自动发现并加载。

## 发现规则（DSH）

DSH 的 `dsh-skill-filesystem` provider 按以下优先级扫描技能根目录，**只扫描一层**，只认 `<root>/<name>/SKILL.md` 或 `<root>/<name>.md`：

| 优先级 | 来源 | 路径 |
|---|---|---|
| 100 | project-dsh | `<项目根>/.dsh/skills` |
| 200 | project-agents | `<项目根>/.agents/skills` |
| 300 | custom | 配置 `Config.customSkillDirs` |
| 400 | user-dsh | `~/.dsh/skills` |
| 500 | user-agents | `~/.agents/skills` |

项目根 = 最近的包含 `.git` 的祖先目录；没有 `.git` 时退化为当前工作目录。同名技能取优先级高者。所以技能目录下不要再嵌套子目录放技能。

## 已安装：mattpocock/skills

- 上游：<https://github.com/mattpocock/skills>（MIT，见 [LICENSE](LICENSE)）
- 版本：commit `bbadaa631c37af594e5a05c9cefacd9956136b18`（2026-11-27），插件版本 1.3.2
- 安装日期：2026-11-29
- 安装位置：`.agents/skills/<skill>/`，共 27 个技能，即上游插件清单 `.claude-plugin/plugin.json` 中的推广集合（`skills/engineering` + `skills/productivity`）
- 未安装：上游 `skills/misc`、`skills/in-progress`、`skills/deprecated`（前两者非推广集合，后者已退役）；需要时从上游对应目录复制同样的一层结构即可

上游布局是 `skills/<分类>/<技能>/SKILL.md`（两层），安装时已展平为 `skills/<技能>/SKILL.md`（一层），以符合 DSH 的发现规则。每个技能目录连同其 `references/`、`scripts/`、`agents/` 等配套文件一起复制，未改动任何内容。

分类：

- model-invocable（模型可自行加载）：`code-review`、`codebase-design`、`diagnosing-bugs`、`domain-modeling`、`pr`、`prototype`、`research`、`tdd`、`wizard`、`writing-for-agents`、`grilling`
- user-invocable（不进入模型目录，只能在输入里用 `/技能名` 手动触发；frontmatter 里 `disable-model-invocation: true`）：`ask-matt`、`grill-me`、`grill-with-docs`、`implement`、`implement-spec`、`improve-codebase-architecture`、`retro`、`setup-matt-pocock-skills`、`to-spec`、`to-tickets`、`triage`、`wayfinder`、`handoff`、`teach`、`to-questionnaire`、`wait-what`

### 更新

```powershell
$tmp = Join-Path $env:TEMP 'mp-skills'
git clone --depth 1 https://github.com/mattpocock/skills.git $tmp
foreach ($b in 'engineering','productivity') {
  Get-ChildItem "$tmp\skills\$b" -Directory | ForEach-Object {
    Copy-Item $_.FullName "D:\code\dsh-router\.agents\skills\$($_.Name)" -Recurse -Force
  }
}
git -C $tmp rev-parse HEAD   # 记到本文件
```

DSH 会监听该目录（depth 1），新增/重命名/删除技能或修改 `SKILL.md` frontmatter 后无需重启；技能正文修改在下一次加载时生效。

### 下一步

上游要求每个仓库跑一次 `setup-matt-pocock-skills`，它会询问 issue tracker（GitHub / GitLab / 本地文件）、triage 标签和文档存放位置，并写出项目级配置。其余工程类技能（`to-spec`、`to-tickets`、`triage`、`wayfinder` 等）依赖这份配置。
