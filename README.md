# 需求会话树 · Session Tree (`local.session-tree`)

跨平台（**macOS & Windows**）Orca 插件与独立悬浮侧边栏，按真实分叉整理 Bot 会话、实时聚合全员状态与未读完成提醒，并提供桌面右上角方案 3 悬浮通知卡片。

## 核心能力

- **左侧极窄 Bot 头像轨**：按 Orca 侧边栏顺序固定展示全部本机 Bot，复用头像/简称与实时状态角标（需要你 / 失败 / 运行中 / 未读完成 / 等待中 / 进行中），单击仅切会话树不打断主窗口。
- **顶部「⚡ 全局活跃」总览**：一屏汇总全部本机 Bot 的活跃会话，支持跨 Bot 搜索、状态筛选与一键跳转。
- **全 Bot 跨会话通知（方案 3）**：左侧身份栏 + 钉住开关（📌）+ 底部倒计时条 + 多卡时间倒序排列 + 全部关闭，支持 15s / 30s / 60s / 常驻切换与点击直达原会话。
- **外观同步与固定**：自动跟随 Orca「设置 → 外观」的浅色/深色与主题配色，同时支持一键固定浅色/深色。
- **纯本地只读**：不修改 Orca 安装包、不写入 Orca 数据库，仅使用官方 CLI 与只读 `node:sqlite`。

---

## 安装指南

### 1. 安装 Orca 插件本体（macOS & Windows 通用）

```bash
orca plugin install https://github.com/zxc408828359/orca-session-tree.git
# 若为私有仓且已在本地 clone，也可直接安装本地目录：
# orca plugin install .
```

安装后即可在 Orca 右侧栏或分栏标签中直接使用「需求会话树」。

---

### 2. 安装独立悬浮窄窗 + 桌面右上角通知（可选，推荐）

克隆仓库到本地后运行对应平台的构建命令：

#### macOS（需要 Xcode Command Line Tools + Node 22+）

```bash
git clone git@github.com:zxc408828359/orca-session-tree.git
cd orca-session-tree
node build.mjs
node native/build.mjs ~/Applications
```

完成后在 Orca 插件顶部点 **「悬浮」** 即可一键唤起。

#### Windows 10 / 11（需要 .NET 8 SDK + Node 22+，系统已内置 WebView2 Runtime）

```powershell
git clone https://github.com/zxc408828359/orca-session-tree.git
cd orca-session-tree
orca plugin install .
node build.mjs
node native/build.mjs
```

构建脚本会自动编译并将 `SessionTree.exe` 及资源安装到：
`%LOCALAPPDATA%\local.session-tree\companion\SessionTree.exe`

完成后在 Orca 插件顶部点 **「悬浮」** 即可一键唤起独立置顶窄窗与右上角桌面通知。

---

## 开发与测试

```bash
node build.mjs
node --test tests/*.test.mjs
orca plugin validate .
```
