# 出口 + 解锁检测（简洁版）Egern / Surge 面板

一个面板同时看：

- 当前出口 IP、国家/城市、宽带/机房/移动/代理（IPv6 出口与主出口不同时多一行）
- Netflix、Disney+、ChatGPT、Claude、Gemini、YouTube 是否可用及地区
  （🟢 可用 / 🟡 部分可用，如仅自制剧、仅网页 / 🔴 不可用 / ⚪ 没测出来）

排版示例（苹果风：SF Symbol 地球图标 + 系统色状态点 + 细分隔线）：

```
🇯🇵 Tokyo · JP
🛜 203.0.113.10
🏢 机房 · Example ISP
──────────────────
🎬 Netflix 🟢 JP
🏰 Disney+ 🟢 JP
🤖 ChatGPT 🟢 JP
🧠 Claude  🟢 JP
✨ Gemini  🟢 JP
▶️ YouTube 🟢 JP
──────────────────
🕐 02:31 更新 · 6/6 可用
```

## 安装（Egern）

工具 → 模块 → 右上角 + → 粘贴模块地址：

```
https://raw.githubusercontent.com/anC8899/myruleset/main/egern-exit-panel/exit-panel.sgmodule
```

装好后在 Egern 首页面板区点刷新即可检测（默认手动刷新，不后台轮询）。

## 原生小组件版（真 iOS 卡片）

面板版是 Surge 兼容格式，只有纯文字。想要苹果风卡片（SF Symbols 图标、
系统色、深浅色自适应、放主屏幕/锁屏），装原生小组件模块：

工具 → 模块 → 右上角 + → 粘贴：

```
https://raw.githubusercontent.com/anC8899/myruleset/main/egern-exit-panel/exit-widget.yaml
```

装好后：底部 **分析** 标签页 → 左上角进 **小组件画廊**，在「模块小组件」
里找到「出口检测」；放桌面则长按主屏幕空白处 → + → 搜索 Egern →
选中号尺寸 → 添加后长按小组件 → 编辑小组件 → 选「出口检测」。

小组件由 iOS 系统定时刷新（脚本里设了 30 分钟后刷新、结果缓存 5 分钟），
不像面板点刷新立刻出结果。建议两个都留：桌面一眼看状态，
当场测新节点用面板。

## 怎么读结果

- 面板测的是**当前分流结果**：每个服务走你规则里给它的那条线，
  出口 IP 那行走的是 ip-api.com / ipwho.is 在你规则里的去向。
- 想测某个具体节点（如 Route64 东京、Enzonic 线），先把相关策略组
  切到那个节点，再刷新面板。
- ⚪ 表示这次没测出来（超时/线路抖动），脚本会自动重试一次，
  还不行就手动再刷新；⚪ 不等于不可用。

## 说明

- 检测判据参考 HotKids/Rules 的 media-check 公开实现，只保留六个服务。
- 出口类型来自 ip-api.com 的 hosting/proxy/mobile 标记，仅供参考，
  住宅/机房判断不保证百分之百准确。
- 脚本不收集、不上传任何数据；请求只发往各服务官网和 IP 查询接口。
