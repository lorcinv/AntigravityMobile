# Antigravity Mobile

面向 Android 的轻量级 Google Antigravity 网页版（`https://antigravity.google.com`）独立客户端。

以原生 Android WebView 外壳（零第三方依赖、安装包约 165 KB）搭配注入式移动端增强层，将 Antigravity 桌面网页端的完整能力（多项目切换、云端对话、模型和思考强度选择、实时额度、完整设置页、侧边辅助面板）重构为顺手的手机单手体验，内置中文界面。

## 下载安装

前往 [Releases](https://github.com/lorcinv/AntigravityMobile/releases/latest) 下载最新的 `Antigravity-x.x.x-android.apk` 直接安装。

- **系统要求**：Android 8.0（API 26）及以上，目标 SDK 为 Android 15（API 35）
- **升级说明**：同签名版本可直接覆盖安装，保留已登录的 Google 账号 Cookie 状态
- **网络提示**：应用直接访问 Google 官方服务，请确保当前网络可正常连接 `antigravity.google.com`、`accounts.google.com`

## 核心特性

### 极简悬浮胶囊，释放对话视野
- 去掉顶部厚重标题栏和居中对话名，改用毛玻璃悬浮胶囊：左上角打开侧边栏，右上角收敛为「新建对话 + `⋮`」双按钮胶囊。
- 原先漂在对话右上角、点开就把聊天压扁的「辅助面板（Side Panel）」按钮已收进 `⋮` 菜单；展开后以全屏浮层覆盖呈现，底层对话保持全宽，支持左上角返回或系统返回键关闭。

### 输入框上方圆角额度条
- 紧贴输入框上方内嵌同宽圆角额度条，分色展示 **Gemini**（蓝色）和 **其他**（紫色）模型组的 **周** / **5h** 双窗口余量进度条。
- 随输入法平滑抬升、不挡消息；点击额度条向上弹出详情卡片，查看各窗口剩余刷新倒计时，收起时不误弹键盘。

### 跟手滑动抽屉、流内固定头像
- 全屏任意位置右滑呼出全高侧边栏，左滑、点遮罩或按返回键收起，冷启动零闪烁。
- 完整保留「新建对话」「自定义配置」「远程控制」「项目」「对话」「云端对话」；顶部操作项居中对齐，底栏左侧为无框设置齿轮，右下角流内锁定显示 Google 真实头像和 AI Pro 彩环，点按直接弹出原生账号切换界面。

### 手机端设置重构、内置中文界面
- 将桌面宽屏设置页重构为全屏「分类列表 → 详情子页」两级结构，支持系统返回键逐级回退，进入一级页时分类箭头首帧固定不跳动。
- 针对触屏优化分段胶囊（「排队发送 / 立即发送」「主题」「对话宽度」等）、开关、取色块、下拉选框，并将所有下拉浮层约束在视口内，防止 Android WebView 横向撑宽。
- 首页问候语、侧边栏、模型菜单、设置项均已内置中文，聊天正文和代码块保持原样不干预。

### 深浅色同步、原生系统适配
- 采用 Android DayNight 双主题，内置状态栏、导航栏实时同步桥接；在「设置 → 外观」或右上角 `⋮` 菜单均可一键切换深色 / 浅色并持久化保存。
- 登录环节自动切回标准 Android WebView User-Agent，兼容 Google 原生账号认证；支持文件上传、附件下载、录音权限、桌面快捷方式、系统返回键分层拦截。

## 目录结构

```text
AntigravityMobile/
├── android/
│   ├── AndroidManifest.xml                  # 应用清单、权限及版本号
│   ├── assets/
│   │   └── ag_mobile_enhancer.js            # 移动端布局重构、手势、额度条、内置汉化脚本
│   ├── res/
│   │   ├── values/styles.xml                # 浅色主题样式
│   │   ├── values-night/styles.xml          # 深色主题样式
│   │   ├── xml/shortcuts.xml                # 桌面长按快捷方式
│   │   └── drawable* / mipmap*/             # 应用图标、启动页资源
│   └── src/io/github/lorcinv/antigravity/
│       └── MainActivity.java                # 原生 WebView 宿主、UA 切换、主题桥接、权限下载处理
├── assets/
│   └── antigravity-icon.png                 # 源图标素材
├── scripts/
│   ├── build-android.ps1                    # Windows 一键编译、对齐、签名脚本（无需 Gradle）
│   └── generate-icons.py                    # 自适应图标、多分辨率 mipmap 生成脚本
├── LICENSE
└── README.md
```

## 从源码构建

项目不依赖 Gradle，直接调用 JDK 17、Android SDK 35 命令行工具（`aapt`、`d8`、`zipalign`、`apksigner`）及 Python `Pillow` 即可在数秒内完成打包。

### 环境要求

- **JDK 17**（配置 `JAVA_HOME` 或通过 `-JavaHome` 指定）
- **Android SDK Platform 35**、**Build-Tools 35.0.0**（配置 `ANDROID_SDK_ROOT` / `ANDROID_HOME` 或通过 `-AndroidSdk` 指定）
- **Python 3** + `Pillow`（`pip install pillow`，用于生成图标）

### 编译命令（Windows PowerShell）

```powershell
# 读取环境变量中的 JAVA_HOME 和 ANDROID_SDK_ROOT
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/build-android.ps1

# 或手动传入路径
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/build-android.ps1 `
  -JavaHome "C:\path\to\jdk-17" `
  -AndroidSdk "C:\path\to\android-sdk"
```

- 产物输出至 `release/Antigravity-<version>-android.apk`，默认版本号取自 `android/AndroidManifest.xml`（也可用 `-Version 1.4.8` 临时覆盖）。
- 首次本地构建会自动在 `.android-signing/` 下生成独立的 RSA 3072 签名密钥和密码文件（已被 `.gitignore` 忽略，请勿提交到公开仓库）。

## 更新日志

### 1.4.7
- **首页项目栏置顶紧贴**：将首页「无项目」选择栏移至额度条上方并调小字号，使额度条紧贴输入框。
- **修复对话顶部遮挡**：为消息滚动容器（`autoscroll-viewport`）补足顶部安全留白，首条消息稳定落在悬浮胶囊下方。
- **彻底修复深浅色混色**：修正 React `themeModeProvider` 真实枚举入参（`1` 跟随系统 / `2` 浅色 / `3` 深色），移除残缺的局部 CSS 覆写，让侧边栏、输入框、消息气泡、状态栏完整同步切换。
- **优化额度条点击体验**：增加事件隔离并锁定编辑器焦点，点击响应更灵敏，收起详情不再误弹键盘。
- **拆分模型切换、思考强度触控**：点击模型主区域直接切模型，点击右侧箭头独立展开思考强度子菜单；点击面板外空白处立即关闭。
- **恢复侧边栏头像切号弹窗**：改为仅隐藏原浮动触发器，点击侧边栏右下角头像正常弹出、关闭原生 Google 账号切换界面。

### 1.4.6
- 改为极简悬浮毛玻璃胶囊顶栏，右侧辅助面板收进 `⋮` 菜单并以全屏浮层展开。
- 额度条搬至输入框上方，改为同宽 `16px` 圆角卡片，点击向上弹出刷新倒计时。
- 头像改为侧栏底栏流内直接渲染真实照片和 AI Pro 彩环，杜绝漂移；侧栏顶部导航统一居中。
- 禁用设置一级入口动画消除右箭头跳动；重做二级分段胶囊、开关、取色块比例；所有下拉浮层约束在视口内，修复 WebView 横向撑宽。
- Android 拆分 DayNight 双主题并新增原生状态栏实时同步桥接。

### 1.4.5
- 移除输入框底栏额外的自制「思考强度」按钮，恢复反重力原生模型菜单；修复 Google AI Pro 彩环遮挡头像照片；去掉设置齿轮圆形底框并收紧底栏留白。

### 1.4.1 – 1.4.4
- 重构手机端设置二级页、全局左右跟手滑动抽屉、软键盘可视区自适应，补齐常用界面和设置中文文案。

### 1.4.0
- 解除全屏层叠上下文限制实现全高高亮侧边栏、修复底部输入框裁切、新增冷启动零闪烁、双色额度条和刷新倒计时。

## 免责声明

本项目为 Google Antigravity 网页版的非官方 Android 封装客户端，仅用于改善移动设备浏览交互体验，不收集或拦截任何用户数据，和 Google LLC 无官方关联。基于 [MIT License](LICENSE) 开源。
