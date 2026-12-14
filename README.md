# 插件更新（dsh-plugin-updater）

检查全部已安装插件（包括本插件自身）的最新版本，并在插件页的「更新」标签里一键全部更新。

DeepSeek Harness 插件页 → 顶部标签栏会多出一个「更新」页签。它列出 profile 里安装的每个插件包、当前版本、可由来源查到的最新版本，以及该插件为什么不能自动更新。

## 功能

- **逐个判断来源**：npm 注册表、GitHub Releases、本地目录 / tarball、git 安装、官方插件，分别用对应方式查询最新版本。
- **按需给结论**：能更新的显示可安装的目标版本；官方、本地、git 安装明确标注「无法自动检查 / 更新」，不猜测。
- **兼容性优先**：npm 版本里只选当前 DSH 接受的版本；只有更高版本但不兼容时标为「新版本不兼容」并保留依赖要求；默认跳过预发布版本，可用「包含预发布版本」开关打开。
- **一键更新全部**：按列表顺序逐个安装，逐个显示结果；失败不会中断其余插件。
- **更新由 Host 复核**：浏览器只发送插件名，目标版本与安装方式永远由 Host 在更新前重新查询当前发布信息后决定，页面无法指定一个来源已不再提供的版本。
- **含自身**：本插件自己也在列表里，标有「自身」；从注册表或 GitHub 发布安装时同样可以更新，本地安装时则去读本仓库的 `package.json` 版本做比较。

## 安装

在 DSH 的插件页点「添加插件」，然后任选一种：

- **本地目录**：选择本仓库目录。DSH 会以链接方式安装，改动代码后重新启用该行即可热重载。
- **打好的包**：`npm pack` 得到 `dsh-plugin-updater-<版本>.tgz`，选择该文件安装。
- **GitHub**：安装 `https://github.com/sharrrkno/dsh-plugin-updater`。

安装后「插件」页会出现 `dsh-plugin-updater` 一行。

## 使用

1. 侧边栏进入「插件」，顶部标签栏切到「更新」。
2. 首次打开会自动检查一次，之后可随时点「检查更新」。
3. 有可更新项时点「一键更新全部（N）」，确认后开始；也可以只更新单行。
4. 每行右侧的「详情」会跳到该插件自己的插件页。

更新过程中插件会卸载再安装，界面可能短暂刷新；更新本插件自身时页面会重新加载。

## 判定规则

| 安装来源 | 最新版本从哪里来 | 如何更新 |
|---|---|---|
| npm 注册表（`name@version`） | `pluginManager.listVersions`（注册表、兼容性、弃用、预发布） | `pluginManager.updateBundle(name, version)` |
| GitHub Releases（`.../releases/download/<tag>/<asset>`） | GitHub Releases API，取语义化版本最高的发布 | 用该发布里的 `.tgz` / `.tar.gz` 资源调用 `installBundle` |
| 本地目录 / tarball（`file:`、`link:`） | 无法查询；仅本插件自身会去读仓库 `package.json` | 不自动更新，提示手动重装 |
| git 安装（`github:owner/repo`、`git+…`） | 无法查询：DSH 不记录本地提交 | 不自动更新 |
| 官方插件（`@deepseek-ai/*`） | 随 DSH 版本发布 | 不自动更新 |

## 限制

- **本地与 git 安装无法自动更新**：它们的版本没有可核对的上游，本插件不猜版本，也不替换安装来源。
- **GitHub 更新依赖发布资源**：发布里必须带 `.tgz` / `.tar.gz` / `.zip`；只有源码压缩包时不会尝试安装。
- **官方插件不归这里管**：官方包跟随 DSH 版本，升级 DSH 即可。
- **网络**：需要能访问 `registry.npmjs.org`、`api.github.com`、`raw.githubusercontent.com`。GitHub API 未认证时限流为每小时 60 次。
- **更新会重启插件**：正在运行的任务可能被中断；更新自身会让页面重新加载。

## 隐私

- 不收集、不上传任何数据，没有配置项，也不写日志文件。
- 只向 npm 注册表与 GitHub 发送公开的版本查询请求；不发送本机路径、账号或凭据。
- 列表中的插件名与来源来自本机 profile，仅在本机界面显示。

## 开发

```sh
node --test test/     # 版本比较、来源解析、判定表的单元测试
node --check index.js client.js lib/*.js
```

结构：

```
index.js             Host 半：服务、扫描编排、更新执行
lib/typert.host.js   Remote 契约（scan / updateOne）
lib/plan.js          判定表：从 bundle 列表与探针结果生成行
lib/sources.js       安装来源解析与发布资源选择
lib/semver.js        版本比较
lib/probes.js        唯一联网的地方：注册表、GitHub、仓库版本
client.js            浏览器半：插件页「更新」标签
```

## English

**dsh-plugin-updater** adds an **Updates** tab to the Plugins page of DeepSeek Harness. It lists every installed plugin, including itself, with the installed version, the newest version its source publishes for the running DSH, and one click that updates everything that can be updated.

Each source is handled on its own terms: npm registry versions go through the plugin manager's compatibility-aware update, GitHub release installs use the newest release asset, and local or git installs are reported as not checkable instead of being guessed at. The Host re-checks a plugin immediately before installing it, so the browser can never pin a version a source no longer publishes.

Requires DSH `^0.3.0-rc.1`. Licensed under MIT.

## 许可证

MIT，见 [LICENSE](./LICENSE)。
