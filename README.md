# Pi-Vision-Extend

👁️ Pi Coding Agent 图片识别扩展 — 让 AI 能够"看见"屏幕内容和图片。

## 功能

| 工具 | 说明 |
|------|------|
| `capture_screen` | 📸 截取屏幕（全屏 / 指定区域） |
| `analyze_image` | 🖼️ 分析本地图片文件（PNG/JPG/WebP/GIF/BMP） |
| `fetch_image` | 🌐 从 URL 下载并分析图片 |
| `find_images` | 🔍 搜索目录中的图片文件 |

## 安装

```bash
# 复制到扩展目录
cp src/index.ts ~/.pi/agent/extensions/vision.ts

# 或通过 git 安装
pi install git:github.com/FuSheng-MG/Pi-Vision-Extend
```

重启 Pi 后生效。

## 使用

```
# 截全屏分析
请问这张截图里有什么？

# 截取特定区域
capture_screen region=0,0,800,600，分析这个区域

# 分析本地图片
analyze_image path=./chart.png question="这个图表的数据趋势是什么？"

# 从 URL 分析
fetch_image url=https://example.com/screenshot.png question="页面上有什么？"
```

## 智能模式

扩展会自动检测当前模型是否支持图片输入：

- **支持图片的模型**（如 GPT-4V、Claude 3 Vision） → 自动隐藏分析工具，由模型原生处理，零额外消耗
- **纯文本模型**（如 DeepSeek） → 显示所有工具，模型通过工具调用分析图片

## 参考

设计参考了以下开源项目：
- [@getpipher/vision](https://github.com/getpipher/vision) — 能力感知的视觉扩展
- [pi-vision-tool](https://github.com/xezpeleta/pi-vision-tool) — Pi 视觉工具
- [@smoose/pi-vision](https://github.com/smoosex/pi-vision) — 轻量视觉扩展

## 许可证

MIT
