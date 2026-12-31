# 柚子厨重置Clash Verge版本

**Windows x64 · 莉莉子版 2.5.10**　[下载便携版 ZIP](https://github.com/med1cago/Yuzu-Clash-Verge-Reset/releases/latest/download/Clash-Verge-Reset-2.5.10-windows-x64.zip) · [版本与校验信息](https://github.com/med1cago/Yuzu-Clash-Verge-Reset/releases/latest)

这是基于 [Clash Verge Rev](https://github.com/clash-verge-rev/clash-verge-rev) 的非官方改版。第一次用代理，可以跟莉莉子做一遍交互练习。已经有配置，可以直接导入，右键点她查看当前线路和上下行速率。

## 开始使用

1. 下载上方 Windows 便携包，完整解压到一个新文件夹。GitHub 自动生成的 Source code 压缩包用于开发。
2. 保留 app 下的内核、服务和资源目录，运行 **app/Clash Verge重制版.exe**。需要 Microsoft Edge WebView2 运行环境。本版未签名，请先核对发布页上的 SHA-256。
3. 在「订阅」导入自己的配置。练习中的节点只用于演示，安装包不提供订阅或访问凭据。
4. 在「代理」选择线路，再按需要开启系统代理或虚拟网卡。切换客户端之前请备份配置，避免多个客户端同时接管网络。

## 莉莉子能做什么

| 操作 | 效果 |
| --- | --- |
| 点一下或拖动 | 捏捏莉莉子，或把她放到顺手的位置。跨过窗口中线时会转身。 |
| 右键 | 直接查看线路与速率，再点一次刷新。 |
| 设置 → 莉莉子 | 切换大头和全身形象，调整大小、配乐和音量。 |
| 网络异常 | 先看简短建议，展开「详细一点」查看原因。鼠标停在卡片上时暂停倒计时。 |
| 开场动画 | 按任意键或点击画面跳过。 |

## 网络提醒

开启故障提醒且能识别当前出口时，程序会通过当前节点定期向 Cloudflare 的 `https://cp.cloudflare.com/generate_204` 发出轻量请求，服务方能看到出口 IP。连续四次成功探测均为 400–5999 毫秒、跨度至少 90 秒时，莉莉子可能探头询问是否换线。点击后由你自己选线。该数值只反映探测目标的延迟，无法代表下载带宽。

规则模式跟踪可解析的默认 MATCH 出口。专属四节点推荐仅在匹配预设东京配置时出现。其他订阅可使用通用功能。可以在「设置 → 网络提醒」关闭提醒。

## 构建和许可

发布包包含配乐和交互语音。开发仓库忽略的本地配乐和捏脸音频未单独上传，直接从源码构建时相应声音可能缺失。

本仓库提供开发提交 `65b1284` 的发布源码快照。Windows 上安装 Rust、MSVC、Node.js 与 pnpm，按上游项目说明准备内核和资源后，在仓库根目录依次执行：

```powershell
pnpm install --frozen-lockfile
pnpm run web:build --mode widget
cargo build --locked --profile fast-release -p clash-verge --bin clash-verge --features dev-sidecar
```

代码沿用上游 [GPL-3.0 许可](LICENSE)。感谢 Clash Verge Rev、Mihomo 及相关开源项目。角色、美术、音频和其他第三方素材的权利归各自权利人所有。本项目与原作及上游团队没有官方合作关系。
