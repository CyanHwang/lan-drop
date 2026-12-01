# Installing ffmpeg (optional)

ffmpeg is not required. Without it LanDrop still transfers files and previews
images, video and documents.

With it, the browser gains:

| Capability | Without ffmpeg | With ffmpeg |
|---|---|---|
| Video thumbnails | icon only | a frame from the clip |
| HEIC / HEIF (iPhone photos) | no preview | preview |
| AVIF | no preview | preview |
| Video the browser cannot decode (MKV, AVI, …) | download only | transcoded to MP4 and played inline |

LanDrop only calls `ffmpeg` from the system PATH. It does not bundle it, download
it, or change any system setting.

---

## Windows

### 1. Download

Open the official download page: <https://ffmpeg.org/download.html>

Under **Windows**, click **Windows builds from gyan.dev** (or BtbN), then
download:

```
ffmpeg-release-essentials.zip
```

> `essentials` is enough. `full` is much larger and LanDrop uses none of it.

### 2. Extract

Unpack it somewhere permanent, for example:

```
C:\ffmpeg
```

Check that this file exists afterwards:

```
C:\ffmpeg\bin\ffmpeg.exe
```

### 3. Add it to PATH

1. Press `Win + R`, type `sysdm.cpl`, press Enter.
2. Open **Advanced** → **Environment Variables**.
3. In the top half (**User variables**) select `Path` and click **Edit**.
4. Click **New** and enter:

   ```
   C:\ffmpeg\bin
   ```

5. Click **OK** on every window.

> The entry is the `bin` folder, not `C:\ffmpeg` itself.

### 4. Verify

Open a **new** Command Prompt (an old one still has the previous PATH) and run:

```
ffmpeg -version
```

A version string means it worked.

### 5. Let LanDrop notice

Restart LanDrop. The line in the options area changes from "No ffmpeg on PATH"
to "ffmpeg found".

---

## macOS

With Homebrew:

```bash
brew install ffmpeg
```

No Homebrew yet: <https://brew.sh>

Verify, then restart LanDrop:

```bash
ffmpeg -version
```

---

## Linux

Debian / Ubuntu:

```bash
sudo apt update
sudo apt install ffmpeg
```

Fedora:

```bash
sudo dnf install ffmpeg
```

Arch:

```bash
sudo pacman -S ffmpeg
```

Verify, then restart LanDrop:

```bash
ffmpeg -version
```

---

## Troubleshooting

**LanDrop still says ffmpeg is missing.**

- Restart LanDrop after changing the environment. On Windows, also make sure
  the terminal is a new one.
- Confirm the entry is `C:\ffmpeg\bin`, not `C:\ffmpeg`.
- Run `ffmpeg -version` in a terminal. If that fails, LanDrop cannot see it
  either.

**"is not recognized as an internal or external command"**

The PATH change did not take effect. Recheck step 3, then open a new terminal.

**Can I just drop the exe next to LanDrop?**

No. LanDrop looks at PATH only, not its own folder. Adding `C:\ffmpeg\bin` to
the user PATH (what step 3 does) needs no administrator rights.

**Does uninstalling ffmpeg affect uploaded files?**

No. ffmpeg only produces previews; the files are unrelated to it.
