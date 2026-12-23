# LiteConvert · 现代跨平台音视频格式转换器

基于 **Electron + React 19 + Vite + FFmpeg** 的桌面应用：选择文件夹 → 自动扫描音乐与视频 → 选择目标格式与输出目录 → 批量转换，全程本地处理，文件不上传。

界面采用深色科技感设计（青 → 靛 → 紫渐变、玻璃拟态、微光进度），并完整支持浅色主题与响应式布局。

---

## 功能特性

- **文件夹批量扫描**：选择源文件夹后递归扫描（可关闭递归），自动识别 16 种音频与 21 种视频扩展名，跳过 `node_modules`、系统目录与无权限目录且不中断整体扫描。
- **媒体信息探测**：通过 ffprobe 并行读取时长、码率、分辨率、帧率、音视频编码与声道信息，展示在文件列表中。
- **13 种目标格式**，参数可配：
  - 音频：MP3、M4A/AAC、AAC、FLAC、WAV、OGG Vorbis、OPUS（码率可选 128–320 kbps）
  - 视频：MP4(H.264)、MKV(H.264)、WebM(VP9)、MOV(H.264)、AVI(Xvid)、GIF（分辨率 / 画质 / 帧率 / 宽度可调）
- **智能校验**：纯音频文件不能转换为视频/GIF；输出同名冲突支持自动重命名、覆盖、跳过三种策略，并防止输出文件覆盖源文件。
- **转换队列**：1–4 并发可调，实时显示每个任务的百分比、速度、剩余时间与迷你进度条；支持单个取消（先优雅写入 `q`，超时强杀进程树）与全部取消。
- **结果与错误友好展示**：环形总进度、完成/失败/取消计数、结果横幅；失败任务可打开详情查看 FFmpeg 最后 12 行 stderr，并一键复制诊断信息。
- **自动保存**：开启后直接输出到目标文件夹；关闭时每个文件弹出“另存为”对话框。完成后可选系统通知与自动打开输出目录。
- **设置持久化**：源目录、输出目录、格式与参数、冲突策略、并发、主题等自动保存到用户目录，重启后恢复。
- **FFmpeg 来源可配置**：默认使用随应用打包的 `ffmpeg-static` / `ffprobe-static`，也可在“引擎设置”中指定自定义可执行文件，或回退到系统 PATH 中的 FFmpeg。
- **跨平台自动构建**：GitHub Actions 在 Ubuntu / Windows / macOS 三平台打包，推送 `v*` 标签自动发布 GitHub Release。

## 支持的输入格式

- 音频：`mp3 wav flac aac m4a ogg oga opus wma aiff aif amr ac3 mka ape m4b`
- 视频：`mp4 mkv mov avi webm flv wmv m4v mpg mpeg 3gp 3g2 ts mts m2ts rmvb rm f4v vob ogv dv`

扩展名与目标格式的唯一数据源是 [`shared/formats.json`](shared/formats.json)，主进程与渲染层共用。

---

## 技术架构

```
┌─────────────────────────────── Electron 渲染进程 (React 19) ───────────────────────────────┐
│  App.jsx 编排状态；components/ 下的 SourcePanel / FileTable / FormatPanel / ConvertPanel   │
│  仅通过 window.api (preload 白名单) 通信，contextIsolation + sandbox 开启                  │
└──────────────────────────────────────────────┬──────────────────────────────────────────────┘
                                                │ IPC（invoke/handle + 事件推送）
┌──────────────────────────────────────────────┴──────────────── Electron 主进程 ────────────┐
│  electron/main.js   窗口 / 单实例 / 安全配置                                                │
│  electron/preload.js 受限 API 桥                                                            │
│  electron/ipc.js    扫描 / 探测 / 转换 / 设置 / 对话框 / Shell                              │
│  electron/store.js  设置原子写入 userData/liteconvert-settings.json                         │
│  electron/ffmpeg/   binary(引擎解析) scanner probe args(编码器参数) planner(冲突) queue     │
└───────────────────────────────────────────────────────────────────────────────────────────┘
                                                │ child_process
                              ffmpeg / ffprobe（内置静态二进制或系统安装）
```

转换进度通过 ffmpeg `-progress pipe:1 -nostats` 输出的 `out_time_us` 解析，不依赖脆弱的 stderr 正则。

## 环境要求

- **Node.js ≥ 20.19**（推荐 Node 22 LTS）与 npm 10+
- 开发模式无需单独安装 FFmpeg：`ffmpeg-static` 与 `ffprobe-static` 会作为可选依赖自动安装（当前平台二进制）
- 如需使用系统 FFmpeg（或内置二进制不可用的平台）：请安装 FFmpeg 6+ 并确保 `ffmpeg` / `ffprobe` 在 PATH 中，或在应用内“引擎设置”指定路径
- Linux 运行 Electron 需要常见桌面库（Ubuntu/Debian）：`libgtk-3-0 libnss3 libatk1.0-0 libatk-bridge2.0-0 libgbm1 libasound2t64 libxss1 libxtst6 libatspi2.0-0 libdrm2 libnotify4`

## 快速开始

```bash
# 1. 安装依赖
npm install

# 2. 开发模式（同时启动 Vite 热更新与 Electron）
npm run dev

# 也可以只启动浏览器版 UI（仅界面调试，IPC 能力不可用）
npm run dev:web

# 3. 构建渲染层到 dist/renderer
npm run build:renderer

# 4. 直接以生产方式启动 Electron
npm start
```

### 测试

```bash
# 真实 FFmpeg 端到端流水线：生成夹具 → 扫描 → 探测 → 转码 mp3/mkv → 断言产物与编码
npm run test:pipeline

# Electron 集成冒烟：启动真实主进程 + preload，加载生产构建并走完整 IPC 流程
# （无显示器的 Linux 请使用：xvfb-run -a npm run test:smoke）
npm run test:smoke
```

### 打包桌面安装包

```bash
npm run dist          # 当前平台全部目标
npm run dist:win      # Windows：NSIS 安装包 + 便携版（x64）
npm run dist:mac      # macOS：dmg + zip（x64 / arm64）
npm run dist:linux    # Linux：AppImage + deb（x64）
```

产物输出到 `release/`。打包时 `ffmpeg-static` / `ffprobe-static` 会通过 `asarUnpack` 释放到 `app.asar.unpacked` 并保留可执行权限；[`scripts/after-pack.cjs`](scripts/after-pack.cjs) 会在打包后删除其他平台的 ffprobe 二进制以减小体积。

> Linux 下以 **root** 身份运行 Electron（容器/CI）时必须传入 `--no-sandbox`，`npm run test:smoke` 已内置该参数；普通桌面用户无需此参数。

---

## 使用指南

1. **选择源文件夹**：点击左侧“选择文件夹”，需要递归子目录时保持“包含子文件夹”开启；列表会自动扫描并显示每个文件的编码信息。可使用搜索框与类型筛选，勾选要转换的文件（支持全选 / 半选）。
2. **设置目标格式与输出**：在中间面板选择目标格式磁贴，按需调整码率 / 分辨率 / 画质；选择目标文件夹，配置同名冲突策略、并发数与“自动保存”。
3. **开始转换**：点击“开始转换”，右侧面板实时展示总进度与每个任务的状态；完成后可打开输出目录，失败任务可展开错误详情并复制诊断信息。

所有设置会自动保存，下次打开应用时保持上次的工作状态。

## GitHub Actions 自动构建

工作流位于 [`.github/workflows/build.yml`](.github/workflows/build.yml)：

- 每次 push / PR：在 Ubuntu 上执行 `npm ci` → 流水线测试 → 渲染层构建 → `xvfb-run` Electron 冒烟测试。
- 构建矩阵：`ubuntu-latest`、`windows-latest`、`macos-latest` 分别打包 Linux（AppImage/deb）、Windows（exe/便携 exe）、macOS（dmg/zip，x64 + arm64），并上传为 Actions 制品（保留 14 天）。
- 推送版本标签（如 `git tag v1.0.0 && git push --tags`）或在 Actions 中手动勾选 publish 时，`electron-builder --publish always` 会把安装包与 `latest*.yml` 自动发布到对应版本的 GitHub Release。
- macOS 图标在 CI 中由 `scripts/make-icons.mjs` 生成的 1024×1024 PNG 通过 `sips` + `iconutil` 合成 `.icns`；Windows/Linux 图标直接使用仓库内 `build/icon.ico` 与 `build/icon.png`（均由该脚本纯 Node 生成，无需图像工具）。

> 未购买代码签名证书时，Windows SmartScreen 与 macOS Gatekeeper 可能提示未知发布者，属于未签名应用的正常现象。

## 目录结构

```
liteconvert/
├── electron/                  # Electron 主进程（CommonJS）
│   ├── main.js                # 应用生命周期与窗口
│   ├── preload.js             # contextBridge 安全 API（window.api）
│   ├── ipc.js                 # IPC handlers 与参数校验
│   ├── store.js               # 设置持久化
│   └── ffmpeg/
│       ├── binary.js          # FFmpeg/FFprobe 发现与版本检测
│       ├── scanner.js         # 文件夹递归扫描
│       ├── probe.js           # ffprobe 元数据
│       ├── args.js            # 各格式 FFmpeg 参数（单一构建入口）
│       ├── planner.js         # 输出路径与冲突策略
│       └── queue.js           # 并发队列、进度解析、取消
├── src/                       # React 渲染层
│   ├── App.jsx                # 状态编排与事件订阅
│   ├── components/            # Header/SourcePanel/FileTable/FormatPanel/ConvertPanel 等
│   ├── lib/utils.js           # 格式化与展示辅助
│   └── styles/global.css      # 设计系统 / 深浅主题 / 响应式
├── shared/formats.json        # 格式目录与扫描扩展名（跨进程共用）
├── scripts/
│   ├── dev.mjs                # Vite + Electron 联动开发
│   ├── make-icons.mjs         # 纯 Node 生成 PNG/ICO 图标
│   ├── after-pack.cjs         # electron-builder 打包后裁剪跨平台二进制
│   ├── test-pipeline.mjs      # 真实 FFmpeg 端到端测试
│   └── smoke-electron.cjs     # Electron 集成冒烟测试
├── build/                     # 应用图标（icon.png / icon.ico）
├── electron-builder.yml       # 跨平台打包配置
├── vite.config.mjs
└── .github/workflows/build.yml
```

## 许可证

[MIT](LICENSE)
