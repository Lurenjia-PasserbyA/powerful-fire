# 桌面壳迁移：Electron → Tauri 2

v1.2.4 起桌面端不再使用 Electron，改为 Tauri 2（Rust + 系统 WebView）。前端代码零改动，`dist/` 原样被打进安装包。

## 1 为什么换

| 维度 | Electron（v1.2.3） | Tauri 2（v1.2.4） |
|---|---|---|
| 运行时 | 每个安装包内置一份 Chromium + Node | 用系统 WebView（Linux WebKitGTK / Windows WebView2 / macOS WKWebView） |
| 安装体积 | Linux zip 120MB、Windows zip 153MB、macOS zip 345–357MB | deb 2.8MB（安装后 5.6MB）、AppImage 78MB、可执行文件 4.3MB |
| 冷启动 | 需要拉起 Chromium 与内置 HTTP 服务 | 直接创建窗口，无 Node 服务 |
| 内存 | 空载 150MB+ | 空载 60–80MB |
| 打包工具链 | Electron Packager / Builder | `tauri build`（Rust 编译 + 系统打包器） |

体积差主要来自“不再随包分发浏览器”。代价是行为依赖系统 WebView 版本，Linux 上需要 `webkit2gtk-4.1`。

AppImage 之所以有 78MB，是因为它必须把 WebKitGTK 等依赖一起塞进镜像才能跨发行版运行；deb 走系统库，所以只有 2.8MB。Linux 分发建议优先给 deb。

## 2 目录结构

```
src-tauri/
├── Cargo.toml               # Rust 依赖：tauri 2 + single-instance
├── build.rs                 # tauri-build
├── tauri.conf.json          # 窗口、bundle、图标、前端目录
├── capabilities/default.json# 权限：仅 core:default
├── icons/                   # 32/128/256/512 PNG + ico + icns（source.svg 可改）
└── src/main.rs              # 单实例窗口 + 启动
```

窗口参数与原 Electron 版一致：1440×900，最小 960×540，背景 `#0B0A0E`，居中，标题 `Powerful Fire`。原来是自建随机端口 HTTP 服务托管 `dist/`，现在由 Tauri 直接把 `dist/` 作为前端资源，通过自定义协议提供，ES 模块与字体不再受 `file://` 限制。

## 3 构建

Linux（本机已验证）：

```bash
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev patchelf
pnpm install
pnpm build          # tsc + vite → dist/
pnpm desktop:build  # → src-tauri/target/release/bundle/
```

产物为 `deb/Powerful Fire_1.2.4_amd64.deb` 与 `appimage/Powerful Fire_1.2.4_amd64.AppImage`。开发时用 `pnpm desktop`，它会自动拉起 vite 并在窗口里热更新。

Windows：装 Rust（MSVC 工具链）、WebView2 Runtime 与 VS Build Tools，执行 `pnpm desktop:build`，产出 `.msi` / `.exe`。Tauri 不支持在 Linux 上交叉编译 Windows 包。

macOS：装 Xcode Command Line Tools 与 Rust，执行 `pnpm desktop:build`，产出 `.dmg` / `.app`。未做 Apple 公证时首次打开需要在“系统设置 → 隐私与安全性”里允许。

## 4 行为差异

- 不再有内置 Node 服务，因此桌面版也不再占用随机端口；联机仍然连接外部专用服务器（`server/`）或局域网房主。
- 单实例锁保留（`tauri-plugin-single-instance`），重复启动会把已有窗口拉到前面。
- 应用菜单为空，与原来 `Menu.setApplicationMenu(null)` 一致。
- 权限收紧到 `core:default`，不暴露文件系统、shell 等插件能力。
- WebSocket 直连 `ws://` 由 WebView 处理；如果某个平台出现混合内容拦截，改用 `wss://` 或在本机跑 `pnpm server` 走同源代理。

## 5 已知限制

- Linux 发行版需提供 WebKitGTK 4.1（Ubuntu 22.04+、Debian 12+）；更老的系统要么升级，要么把 `tauri` 的 `webkit2gtk-4.0` 特性打开重新构建。
- AppImage 运行需要 `libfuse2`。
- 未做代码签名：Windows 会弹 SmartScreen，macOS 会提示“无法验证开发者”。
- 包体变小但首次启动依赖系统 WebView，极老的 Windows 10 需要先装 WebView2 Runtime。

## 6 迁移清单

- 新增 `src-tauri/`（配置、Rust 入口、图标、权限）。
- 删除 `desktop/`（Electron 主进程与 `@electron/packager` 打包脚本）。
- `package.json`：移除 `electron`、`@electron/packager`、`electron-builder`（node_modules 少 236 个包），新增 `@tauri-apps/cli`；脚本改为 `desktop` / `desktop:build`。
- 版本号统一到 1.2.4：`package.json`、`android/app/build.gradle`（versionCode 8）、开始菜单与联机面板的版本文案。
