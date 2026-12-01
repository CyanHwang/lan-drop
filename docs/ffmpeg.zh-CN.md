# 安装 ffmpeg（可选）

ffmpeg 不是必须的。没有它，LanDrop 依然能传文件、看图、看视频、看文档。

装上它之后，浏览器里会多出这几样：

| 能力 | 没有 ffmpeg | 有 ffmpeg |
|---|---|---|
| 视频缩略图 | 只有图标 | 显示画面 |
| HEIC / HEIF（iPhone 照片） | 无法预览 | 正常预览 |
| AVIF | 无法预览 | 正常预览 |
| 浏览器播不了的视频（MKV、AVI 等） | 只能下载 | 转成 MP4 在线播放 |

LanDrop 只调用系统 PATH 里的 `ffmpeg`，不打包、不下载、不改系统设置。

---

## Windows

### 1. 下载

打开官网下载页：<https://ffmpeg.org/download.html>

在 **Windows** 一栏点 **Windows builds from gyan.dev**（或 BtbN），进入发布页后下载这个文件：

```
ffmpeg-release-essentials.zip
```

> 选 `essentials` 就够用，`full` 体积大很多，LanDrop 用不到。

### 2. 解压

把压缩包解压到一个固定位置，例如：

```
C:\ffmpeg
```

解压后确认这个路径存在：

```
C:\ffmpeg\bin\ffmpeg.exe
```

### 3. 加入 PATH

1. 按 `Win + R`，输入 `sysdm.cpl`，回车。
2. 切到 **高级** → **环境变量**。
3. 在上半部分「用户变量」里选中 `Path`，点 **编辑**。
4. 点 **新建**，填入：

   ```
   C:\ffmpeg\bin
   ```

5. 一路点 **确定** 关闭所有窗口。

> 注意填的是 `bin` 目录，不是 `C:\ffmpeg` 本身。

### 4. 验证

**新开**一个命令提示符（旧窗口读不到新的 PATH），执行：

```
ffmpeg -version
```

能看到版本号就成功了。

### 5. 让 LanDrop 认到它

重启 LanDrop。选项区里那句「PATH 中没有 ffmpeg」会变成「已检测到 ffmpeg」。

---

## macOS

用 Homebrew：

```bash
brew install ffmpeg
```

没有 Homebrew 的话先装：<https://brew.sh>

验证：

```bash
ffmpeg -version
```

然后重启 LanDrop。

---

## Linux

Debian / Ubuntu：

```bash
sudo apt update
sudo apt install ffmpeg
```

Fedora：

```bash
sudo dnf install ffmpeg
```

Arch：

```bash
sudo pacman -S ffmpeg
```

验证并重启 LanDrop：

```bash
ffmpeg -version
```

---

## 常见问题

**装完了 LanDrop 还是说没有 ffmpeg？**

- 环境变量改完必须**重启 LanDrop**；Windows 上还要确认命令行是**新开的**。
- 确认填的是 `C:\ffmpeg\bin`，不是 `C:\ffmpeg`。
- 在命令行里跑一次 `ffmpeg -version`，如果这里都不认，LanDrop 也不会认。

**提示"不是内部或外部命令"？**

PATH 没生效。重新检查第 3 步，然后开新窗口再试。

**能不能只放一个 exe 到 LanDrop 目录？**

不行。LanDrop 只查 PATH，不看自己的目录。如果你不想改系统环境变量，可以把 `C:\ffmpeg\bin` 加到当前用户的 PATH（第 3 步就是这么做的，不需要管理员权限）。

**卸载 ffmpeg 会影响已上传的文件吗？**

不会。ffmpeg 只用于生成预览，文件本身与它无关。
