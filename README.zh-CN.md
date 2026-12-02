# LanDrop · 局域网快传

> 把一个文件夹分享给局域网里的每台设备。不装客户端，不注册，不经过云端。

[English](README.md) · **简体中文**

[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Go](https://img.shields.io/badge/Go-1.26+-00ADD8?logo=go&logoColor=white)](go.mod)
[![Wails](https://img.shields.io/badge/Wails-v3-DF0000)](https://v3.wails.io)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux-lightgrey)](#快速开始)

指定一个文件夹，启动服务。对端打开浏览器就能看到完整的目录树：浏览、上传、下载，中断的传输可以接着传。

<p align="center">
  <img src="docs/mobile.zh-CN.png" width="300" alt="LanDrop 手机端 · 浅色">
  <img src="docs/mobile.zh-CN-dark.png" width="300" alt="LanDrop 手机端 · 深色">
</p>
<p align="center"><sub>浏览器端的多选界面。复选框勾选文件和文件夹用于批量下载，点文件夹名称进入目录。主题跟随系统，语言可在顶栏切换。</sub></p>

**本项目全部由 AI 编写。** 仓库中的 Go、TypeScript、CSS、构建配置和文档，每一行都由 AI 生成。

---

## 特性

| | |
|---|---|
| **零客户端** | 对端只需要浏览器。手机扫码、电脑输地址，打开就能用 |
| **多目录共享** | 多个文件夹呈现为一个虚拟根目录，像浏览文件夹一样点进去 |
| **流式传输** | 恒定 256 KB 内存占用，单文件大小不受限制，100 GB 也不吃内存 |
| **批量下载** | 复选框勾选多个文件和文件夹，打包成一个 zip 下载；不压缩，走满局域网带宽 |
| **断点续传** | 上传按 32 MB 分片 + `X-Offset` 续传，字节先进 `.part` 暂存、校验总长后才原子改名；单文件下载走标准 HTTP `Range` |
| **实时进度** | 桌面端显示每个传输的方向、速度、耗时和对端 IP |
| **内嵌查看与 HDR** | 离线预览图片（含 Ultra HDR / AVIF / HEIC）、视频（毛玻璃自定义播放器、HDR 无损封装与色调映射）、Markdown、Word、Excel、CSV、JSON、代码和 PDF |
| **本地视频外链** | 可按需开启 40 款本地播放器（VLC、PotPlayer、IINA、Infuse、MPV、XPlayer 等，含图标），覆盖 Windows / macOS / Linux / iOS / Android 一键唤起 |
| **只读模式** | 只给人看，不让网络改你的文件 |
| **中英双语** | 首次启动自动检测，运行时可切换 |
| **绿色便携** | 配置存在可执行文件同级的 `lan-drop.ini`，拷走即用 |
| **常驻托盘** | 关闭窗口不退出，服务继续运行；从托盘菜单退出才停止 |
| **服务端模式** | 同一个二进制可以不带 GUI 跑在 NAS、树莓派或 Docker 里 |

## 为什么这么小

LanDrop 是一个 [Wails](https://v3.wails.io) v3 应用：Go 写后端，React 写界面，编译成单个二进制。

关键在于它**不含**什么。Wails 不打包浏览器内核，而是驱动系统已有的那个：Windows 上是
WebView2，Linux 上是 WebKitGTK。没有 Chromium，没有 Node 运行时，运行时也不需要
`node_modules`。

结果是一个约 13 MB 的可执行文件，启动即开，空闲时只占几十兆内存。同等功能的 Electron
应用通常在 100 MB 以上，还没算上你的数据。

## 快速开始

### 下载安装

到 [Releases](https://github.com/CyanHwang/lan-drop/releases) 下载对应平台的文件：

- **Windows** —— 单个可执行文件（如 `LanDrop-windows-amd64.exe`），下载后直接运行，不用解压。
- **Linux** —— `.deb` 安装包（如 `LanDrop-linux-amd64.deb`），用 `sudo apt install ./LanDrop-linux-amd64.deb` 安装；桌面图标、菜单项和 GTK/WebKit 依赖会一并装上。

不用预先安装任何运行时。

首次启动时系统可能弹出防火墙提示，**必须允许**，否则其它设备连不上。

### 使用

1. 点「添加文件夹」，选一个要共享的目录（可以加多个）
2. 点「启动服务」
3. 手机连同一个 WiFi，扫二维码或输入界面上显示的地址

传文件就是拖进去、点下载，没有第三步。

### 从源码构建

需要 Go 1.26+、Node.js 18+、[Wails v3 CLI](https://v3.wails.io/getting-started/installation/)。

```bash
git clone https://github.com/CyanHwang/lan-drop.git
cd lan-drop

# 开发模式（热重载）
wails3 dev

# 生产构建，产物在 bin/
wails3 build
```

图标源文件是 `build/appicon.svg`，改动后运行 `wails3 generate icons` 重新生成。

### 服务端模式（无 GUI）

不带桌面界面，只跑 HTTP 服务，适合 NAS、树莓派、容器：

```bash
go build -tags server -o LanDrop-server .
./LanDrop-server -share /data/photos -share /data/docs
```

```
LanDrop 服务已启动（读写模式）

共享目录 2 个：
  photos             /data/photos
  docs               /data/docs

访问地址：
  http://127.0.0.1:57577
  http://192.168.1.10:57577

按 Ctrl+C 停止。
```

参数：

| 参数 | 默认值 | 说明 |
|---|---|---|
| `-addr` | `:57577` | 监听地址，支持 `:57577`、`0.0.0.0:9000`、`127.0.0.1:57577` |
| `-share` | 无 | 共享目录，可重复或用逗号分隔；指定后忽略配置文件 |
| `-config` | 可执行文件同级 `lan-drop.ini` | 配置文件路径 |
| `-readonly` | `false` | 只读模式：禁止上传、新建文件夹、删除 |
| `-auto-port` | `false` | 端口被占用时自动向后找；默认直接报错，避免端口漂移 |

也可以直接用 Docker：

```bash
docker build -f build/docker/Dockerfile.server -t lan-drop .
docker run --rm -p 57577:57577 -v /host/photos:/data/photos lan-drop -share /data/photos
```

## 配置文件

配置存在**可执行文件同级**的 `lan-drop.ini` 里，纯绿色便携。桌面端添加文件夹时会自动写入，也可以直接用记事本改：

```ini
; LanDrop 局域网快传配置文件

[general]
language = en            ; en | zh-Hans
show_hidden = false      ; 显示带系统隐藏属性的项
show_dotfiles = false    ; 显示以 . 开头的项
thumbnails = false       ; 启用缩略图、预览查看与转码
external_players =       ; 例如 vlc, infuse, potplayer, xplayer
filter = *.tmp, node_modules   ; 从列表中隐藏这些

[share_1]
name = 下载
path = D:\Downloads

[share_2]
name = 工作文档
path = D:\Work\Docs
```

两个列表过滤开关对文件和文件夹同时生效，默认都是 `false`。`show_hidden` 只在
Windows 上有意义——那里的文件带隐藏属性；Unix 没有这个概念，点开头是唯一的约定，
由 `show_dotfiles` 控制。

`filter` 按名称隐藏条目。规则之间用逗号或分号分隔，每条是名称或通配符
（`*`、`?`）；`re:` 开头的规则按正则解释，整条不含分隔符时也可以直接写一条正则。
任何无法编译的规则都会被跳过，写错不会让列表挂掉：

```ini
filter = *.tmp; node_modules; re:^\.(git|svn)$
```

模板见 [`lan-drop.ini.example`](lan-drop.ini.example)。真正的 `lan-drop.ini` 在 `.gitignore` 里——它存的是本机路径，不该进版本库。

旧版本在同目录使用 `config.ini`。首次启动时会读取一次并写出 `lan-drop.ini`，
旧文件保留不删，方便自行核对。

### 语言

首次启动时检测操作系统语言并写入 `lan-drop.ini`，之后一律以配置里的值为准——改了系统语言也不会在背后把界面换掉。

两处可以切换：

- **桌面窗口** —— 顶栏的切换按钮，点击后写回 `lan-drop.ini`
- **浏览器端** —— 顶栏的切换按钮，按浏览器记在 `landrop_lang` Cookie

浏览器端默认使用主机的语言配置；在该浏览器里手动选过就以手动选择为准，且不会写回主机配置。
用 `-tags server` 启动且 `lan-drop.ini` 里没有写死语言时，浏览器端改用 `Accept-Language`，
中文手机会直接看到中文。

### 查看文件

每行只保留一个「⋯」按钮；文件可查看、下载、删除（只读模式下不渲染删除项），文件夹只保留删除。可预览的文件直接点文件名也能打开预览。

支持的格式点「查看」会打开全屏预览。整节内容都要求「启用预览与查看」处于打开状态；关闭后这里的能力一概不提供，预览接口也不响应：

- **图片** —— 跟手无延迟 1:1 拖拽、滚轮/双指缩放，顶栏带缩放比例、旋转、透明网格与下载按钮；底栏显示时间戳、大小、分辨率、DPI 以及 HDR 标识（`Ultra HDR` / `HDR10` / `HLG`）。浏览器原生支持的格式（含 Ultra HDR JPEG、HDR PNG、AVIF 以及 Safari 下的 HEIC/HEIF）直接加载原文件，完整保留 EXIF 方向、动图与真 HDR；浏览器无法解码时自动平滑回退到服务端渲染的 JPEG（纯 PQ/HLG 静态图自动做 HDR → SDR 色调映射）。iPhone 拍的 12MP 分块 HEIC 会先拼回整幅并按容器 `irot` 属性转正。双击在适应窗口与 100% 间切换
- **Markdown** —— 本地 `marked` + `DOMPurify` 渲染并消毒，避免文档里的 HTML 在页面里执行脚本，深色模式下提供「纸张白底」切换
- **docx** —— 本地 `docx-preview` 保留 Word 的段落与表格排版，移动端自动缩放到屏宽并支持双指/工具栏缩放及白底切换；**xlsx / xls** —— 本地 `SheetJS` 按虚拟滚动表格还原：列宽、合并单元格、行高、单元格底色和数字格式都取自文件，另有冻结的表头行、行号、可拖拽调整的列宽/行高和斑马纹，铺满窗口宽度。不限制行数，只挂载当前视口可见的行，大工作表也能流畅滚动
- **CSV** —— 解析成同样的表格：自动识别逗号、分号、制表符，引号内可以含分隔符、换行和两个连续引号
- **JSON** —— 以可折叠的树形打开（json-formatter-js）：默认展开一层，点击键名折叠，标题上显示条目数。查看器顶栏的「树形」开关可切换成纯文本；这是页面内的临时偏好，默认开启，不做任何存储。解析失败的文件会自动回退成文本
- **纯文本** —— `.txt`、`.log`、`.ini`、`.json`、`.yaml`、各语言源码等按等宽字体显示，带行号、一键复制与自动换行开关，上限 2 MB / 5000 行（先到者为准）。不是合法 UTF-8 时回退按 GBK 解码
- **PDF** —— 用浏览器自带的 PDF 查看器
- **视频** —— 全新毛玻璃自定义视频播放器，支持键盘快捷键、倍速、循环、铺满/适应画面、画中画、环境光晕、手势滑动进度与长按 2× 临时倍速。优先通过 HTTP `Range` 直放原文件（支持的浏览器可原生真 HDR 播放）；遇浏览器无法打开的容器或有声黑屏（`videoWidth === 0`）时，自动按三级链路回退：先尝试无损重封装为 fMP4（`-c:v copy` 并为 HEVC 附加 `hvc1` 标签，让 `.mkv` 等容器低 CPU 保真 HDR 播放），仍不可解码时再走硬件加速 H.264/AAC 转码（自动探测 `NVENC` / `QSV` / `AMF` / `VideoToolbox` / `VAAPI`，失败无感回退 CPU）并自动执行 HDR → SDR 色调映射（`zscale + tonemap`）防止画面发灰。底栏展示分辨率、帧率、时长、编码与 HDR 类型（`HDR10` / `HLG` / `Dolby Vision`）
- **本地视频外链播放器** —— 开启预览后可在桌面端按需勾选 40 款本地播放器（VLC、PotPlayer、IINA、Infuse、SenPlayer、VidHub、MPV、MX Player、XPlayer 等，均内置官方图标）；网页端的视频行菜单与视频查看器顶栏同步出现入口，仅勾选 1 款时一键直达，多款时桌面端展示限高二级菜单、移动端弹出底部选择蒙层，并在唤起前自动暂停网页播放

所有预览 JS 库与播放器图标均离线内嵌在 `internal/transfer/static/`，按需加载，局域网断网也能用；第三方库许可证见 `internal/transfer/static/vendor/README.md`。

### 预览与查看

桌面窗口选项区里的一个开关，控制除「纯文件传输」以外的一切：列表缩略图、网页查看器与本地视频外链。默认关闭，此时浏览器只显示文件名、大小和时间——没有缩略图，`/api/thumb`、`/api/preview/info`、转码接口都不响应，也没有任何可点开的行。开关状态写在 `lan-drop.ini` 的 `thumbnails`，服务启动与否都能改，关闭时会立即清除缓存。

- 开启后，开关旁会出现「设置本地视频外链」按钮：弹窗默认定位在「推荐」分类，支持按 Windows / macOS / Linux / iOS / Android 筛选并持久化至 `lan-drop.ini` 的 `external_players`
- JPEG / PNG / GIF / WebP / BMP / TIFF 由程序自己解码，无外部依赖
- PATH 里有 `ffmpeg` 时额外支持视频、HEIC/HEIF、AVIF 预览，并能在查看器里无损封装或硬件加速转码（含视频播放与缩略图 HDR → SDR 色调映射）；没有就退回通用图标，这类视频可下载或通过本地播放器打开。没装的话看 [安装 ffmpeg](docs/ffmpeg.zh-CN.md)，下载加配置环境变量大约三分钟
- 缓存放在系统缓存目录（`%LOCALAPPDATA%\lan-drop\thumbs` / `~/.cache/lan-drop/thumbs`），7 天未用或总量超过 256 MB 时自动淘汰。用户清理系统缓存同样会删掉它，不影响任何原文件
- 缓存键是「路径 + 大小 + 修改时间」，覆盖同名文件会自然换图。唯一看不出来的是「大小和修改时间都完全相同」的替换（保留时间戳的拷贝、FAT 的 2 秒精度），此时旧图标会留到文件下次被改动
- 单张约 4 KB，并发解码限制为 2，不会抢传输的 CPU

`-tags server` 部署可以在 ini 里打开，或加 `-thumbs` 强制打开。

## HTTP 接口

手机端页面和所有接口由同一个监听端口提供，没有额外依赖。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/` | 共享目录选择页（只有一个共享时直接跳转） |
| GET | `/s/{share}/{dir}` | 服务端渲染的目录页 |
| GET | `/static/` | 样式、脚本与内置播放器图标，按构建号长期缓存 |
| GET | `/api/thumb?share=&path=&v=&size=large` | 缩略图默认裁成正方形；`size=large` 等比缩放供查看器使用（HDR 源自动做 SDR 色调映射）。`v` 仅用于浏览器缓存 |
| GET | `/api/preview/info?share=&path=` | 查看器用的文件元数据：像素、DPI、帧率、时长、编码、HDR 类型及杜比视界 Profile，缺项不返回 |
| GET | `/api/media/transcode?share=&path=&mode=` | 实时 fMP4 视频流（`mode=remux` 无损封装保留原画 HDR；`mode=sdr` 硬件加速 H.264/AAC 转码并自动做 HDR → SDR 色调映射）；需要 ffmpeg，管道直出不落地 |
| GET | `/api/list?share=&dir=` | 目录列表；`share` 为空时返回虚拟根 |
| GET | `/api/download?share=&path=&inline=1` | 单文件下载，支持 `Range`；`inline=1` 时改为内联显示，供查看器使用 |
| GET / POST | `/api/download/zip?share=&dir=&paths=...` | 批量打包；`paths` 可重复，POST 用表单体提交大量选择 |
| GET | `/api/probe?share=&dir=&name=&total=&mtime=&id=` | 已收到的暂存字节数；带 `total`（及可选 `mtime`/`id` 指纹）时额外返回 `complete` |
| PUT | `/api/upload?share=&dir=&name=` | 分片上传，`X-Offset` 指定续传起点，`X-Total-Size` 声明文件总大小，`X-Chunk-CRC32` 声明本片校验和 |
| POST | `/api/upload/cancel?id=` | 标记某个上传为「用户主动取消」，删除其暂存数据，桌面端据此显示已取消而不是连接中断 |
| POST | `/api/mkdir?share=&dir=&name=` | 新建文件夹 |
| DELETE | `/api/file?share=&path=` | 删除文件或空目录 |
| GET | `/api/info` | 运行状态、共享目录数量、是否只读、当前语言 |

**上传契约**：字节先写进 `<name>.part`，只有累计写入量等于 `X-Total-Size` 时才 `fsync` 并原子改名成正式文件。中途断开时正式文件名下什么都不会出现——半成品不会伪装成完整文件，也不会出现在目录列表里。`X-Offset` 必须等于暂存文件的实际字节数，否则服务端返回 `409` 并附上真实大小。

**跨文件保护**：客户端附带 `X-File-Size` 和 `X-File-Mtime` 作为文件指纹。暂存数据的指纹对不上（同名但不同文件）时，服务端返回 `409` + `reset: true` 并丢弃暂存数据，从 0 重来，而不是把两个文件缝在一起。

**内容校验**：浏览器对每个分片计算 CRC32 并随请求发送（`X-Chunk-CRC32`），服务端边写边算，不一致就把暂存文件回退到本片起点并返回 `422`，由客户端重传这一片。TCP 的 16 位校验和通常由网卡计算，挡不住的情况比想象中多。

**保留与丢弃**：网络中断、客户端掉线这类意外失败会保留 `.part`，下次选同名文件从断点续传；而「取消」和「停止服务」是明确的决定，暂存数据随之删除，不会留下看不见的磁盘占用。

**并发与空间**：同一个目标路径同一时刻只允许一个写入者，第二个设备收到 `409` + `busy: true`。开传前会检查目标卷剩余空间，装不下直接返回 `507`，而不是传到 99% 才失败。

**分片**：浏览器端按 32 MB 分片上传，一次失败最多损失一片。45 秒没有任何进度就判定连接已死，重连后续传；只要字节还在前进就不会放弃重试。

**批量打包**采用不压缩存储（`zip.Store`）——局域网里带宽才是瓶颈，压缩视频和压缩包只是白烧
CPU。zip 是流式输出的，没有 `Content-Length`：浏览器显示不了百分比，中途断开也只能从头再传。
单个大文件建议直接走单文件下载，那条路保留 `Range` 续传。

浏览器端靠「这个文件名下暂存了多少字节」来决定从哪续传。文件指纹（大小 + 修改时间）挡住了最常见的「同名但换了文件」；大小和修改时间都相同的两个不同文件仍然无法区分——那需要内容哈希，代价是两端各读一遍几个 GB。

接口没有版本前缀，也没有 CORS 头——它只服务于内嵌页面，不打算被第三方调用。

## 架构

![架构](docs/architecture.zh-CN.svg)

一个进程，两个前端：

- **桌面端**（React + Wails WebView）负责选目录、启停服务、展示二维码和传输进度。
- **浏览器端**（内嵌在 Go 二进制里的单页 HTML）负责手机上的浏览、上传、下载。它由 `internal/transfer` 的 `go:embed` 打包，走局域网 HTTP 监听器，不经过 WebView 的 asset handler。

两者共享同一个 `transfer.Server`，所以桌面端能看到手机上传的实时进度——通过 `transfer:progress` 事件推回 WebView。

```
main.go              Wails 应用入口：托盘、单实例、窗口生命周期
appservice.go        暴露给前端的服务：目录增删、启停、剪贴板
main_server.go       -tags server 时的入口：纯 HTTP，无 GUI
internal/config      lan-drop.ini 读写与旧格式迁移
internal/i18n        消息表与系统语言检测
internal/transfer    HTTP 服务、路径校验、流式收发、进度上报
  server.go          监听器生命周期、路由注册、路径解析
  handlers.go        单文件下载与写入类接口
  thumb.go           缩略图与查看器大图的渲染（含 HDR 色调映射）、缓存与淘汰
  preview_info.go    查看器用的像素、DPI、HDR 标识、帧率、时长与编码探测
  hdr.go             HDR 视频流探测、滤镜能力检测与色调映射链
  hwaccel.go         FFmpeg 硬件编解码探测（NVENC/QSV/AMF/VideoToolbox/VAAPI）与 CPU 回退
  media.go           无损 fMP4 封装与硬件加速 H.264/AAC 实时转码
  external_players.go 40 款本地视频播放器目录与外链协议规范化
  zip.go             流式批量打包、目录遍历、条目命名
  netutil.go         端口探测、局域网 IP 排序
  view.go            页面渲染：模板数据、路径构建、语言解析与共享 PlayerIconsFS
  templates/         html/template 模板（页面骨架、列表、图标）
  static/            模块化浏览器 CSS/JS（app、player、viewer、sheet、upload）及内置播放器图标
```

## 安全说明

**没有鉴权。** 同一网段内任何知道地址的设备都能读写共享目录。这既是它好用的原因，也是它唯一的风险。

- 只在可信网络（家里、自己开的热点）使用，别在公司网络或公共 WiFi 上开
- 需要给不信任的设备看文件时，用 `-readonly` 启动，写接口会直接返回 403
- 路径做了两层校验：先做词法归一化拦截 `../`，再解析符号链接（包括**尚不存在**的上传目标）确保没有跳出共享根
- 共享目录的绝对路径不会下发给远端，浏览器只看到目录名
- 传输活动里显示对端 IP 和由 `User-Agent` 推断的简短设备标签，两者都来自当前连接，不会写入磁盘，关闭软件即消失
- 删除只允许文件和空目录，`os.Remove` 不做递归删除，共享根本身拒绝删除

发现安全问题请开 [Issue](https://github.com/CyanHwang/lan-drop/issues)，不要公开利用细节。

## 开发

```bash
go test ./...              # 单元测试
go test ./... -short       # 跳过 256 MB 吞吐测试
go vet ./...
go build -tags server .    # 验证服务端模式
```

测试覆盖路径穿越、符号链接逃逸、跨共享隔离、续传 409、Range 下载、只读模式，以及翻译表完整性。

`frontend/bindings` 下的 Wails 生成绑定已提交，全新克隆无需安装 CLI 即可构建。
修改 Go 导出接口后，记得运行 `wails3 generate bindings -ts` 并一起提交。

### 版本管理

`build/config.yml` 里的 `info.version` 是唯一版本来源。其他所有版本号（plist、
Windows 元数据、MSIX 清单、deb 配置、npm 包）都由它派生：

```bash
wails3 task version:sync VERSION=1.2.3  # 全仓库统一改版本
wails3 task version:check               # 校验所有文件是否一致
```

不要手改那些生成文件——`version:sync` 会覆盖它们。CI 每次推送都会跑
`version:check`。推送 `v*` 标签时，CI 会先从标签同步版本号再构建，确保产物版本
与发布标签一致。

发布说明放在 `.github/release-notes/<tag>.md`（例如 `v0.2.0.md`）。某个版本没有
对应文件时，回退到 GitHub 自动生成的发布说明。

## 路线图

- [ ] 传输完成后自动校验（大小 + 可选哈希）
- [ ] 共享目录级别的只读 / 读写开关
- [ ] 可选的访问口令
- [ ] 传输历史持久化

## 许可证

[MIT](LICENSE)
