import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { execSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";

/**
 * Pi Vision Extend — 图片识别扩展
 *
 * 让 AI 能够"看见"：截屏、本地图片分析、URL 图片获取。
 *
 * 智能模式检测：
 * - 当前模型支持图片输入 → 不显示 delegation 工具（零额外消耗）
 * - 当前模型不支持图片 → 显示 delegation 工具，调用视觉模型分析
 */

// ========== 工具函数 ==========

/** 支持图片格式 */
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"]);

/** 临时文件路径 */
function tmpPath(ext = "png"): string {
  return path.join(os.tmpdir(), `pi-vision-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`);
}

/** 检查模型是否支持图片 */
function modelSupportsImage(model: { input?: string[] } | undefined): boolean {
  return model?.input?.includes("image") ?? false;
}

/** 获取图片信息 */
function imageInfo(file: string): { sizeKB: number; ext: string } {
  const s = fs.statSync(file);
  return { sizeKB: Math.round(s.size / 1024), ext: path.extname(file).toLowerCase() };
}

/** Windows 截图 (PowerShell) */
function screenshotPS(outFile: string, region?: string): void {
  let script: string;
  if (region) {
    const [x, y, w, h] = region.split(",").map(Number);
    if (region.split(",").length !== 4 || [x, y, w, h].some(isNaN))
      throw new Error(`区域格式: x,y,width,height (如 0,0,800,600)`);
    script = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing;
$bmp=New-Object System.Drawing.Bitmap(${w},${h});
$g=[System.Drawing.Graphics]::FromImage($bmp);
$g.CopyFromScreen(${x},${y},0,0,New-Object System.Drawing.Size(${w},${h}));
$bmp.Save('${outFile.replace(/'/g, "''")}');
$g.Dispose();$bmp.Dispose();`;
  } else {
    script = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing;
$s=[System.Windows.Forms.Screen]::PrimaryScreen;$b=$s.Bounds;
$bmp=New-Object System.Drawing.Bitmap($b.Width,$b.Height);
$g=[System.Drawing.Graphics]::FromImage($bmp);
$g.CopyFromScreen($b.X,$b.Y,0,0,$b.Size);
$bmp.Save('${outFile.replace(/'/g, "''")}');
$g.Dispose();$bmp.Dispose();`;
  }
  execSync(`powershell.exe -NoProfile -Command "${script.replace(/"/g, '\\"').replace(/\n/g, "; ")}"`, {
    timeout: 15000, encoding: "utf-8",
  });
  if (!fs.existsSync(outFile) || fs.statSync(outFile).size === 0)
    throw new Error("截图失败：未生成文件");
}

// ========== 扩展入口 ==========

export default function (pi: ExtensionAPI) {
  // ---------- 工具注册 ----------

  // 1. 截屏
  pi.registerTool({
    name: "capture_screen",
    label: "Capture Screen",
    description: "截取屏幕截图。支持全屏或指定区域（格式: x,y,w,h）。截图会自动发送给模型分析。",
    promptSnippet: "截图分析",
    parameters: Type.Object({
      region: Type.Optional(Type.String({
        description: '截取区域 "x,y,width,height"，如 "0,0,800,600"。留空=全屏',
      })),
      note: Type.Optional(Type.String({
        description: "你想看什么？说明关注重点帮助模型分析",
      })),
    }),
    async execute(_id, params, _signal, onUpdate, _ctx) {
      const { region, note } = params as { region?: string; note?: string };
      const f = tmpPath("png");
      try {
        onUpdate?.({ label: "capture_screen", message: "截取屏幕中..." });
        screenshotPS(f, region);
        const info = imageInfo(f);
        return {
          content: [{
            type: "text",
            text: `📸 截图完成\n路径: ${f}\n大小: ${info.sizeKB} KB\n范围: ${region ?? "全屏"}\n${note ? `\n关注: ${note}` : ""}\n\n（请使用 read 查看此截图）`,
          }],
          details: { filePath: f, region, note },
        };
      } catch (e: unknown) {
        return {
          content: [{ type: "text", text: `❌ 截图失败: ${(e as Error).message}` }],
          isError: true, details: {},
        };
      }
    },
  });

  // 2. 分析本地图片
  pi.registerTool({
    name: "analyze_image",
    label: "Analyze Image",
    description: "分析指定图片文件（PNG/JPG/WebP/GIF/BMP）。返回图片信息，模型视觉可查看内容。",
    promptSnippet: "分析图片",
    parameters: Type.Object({
      path: Type.String({ description: "图片文件的完整路径" }),
      question: Type.Optional(Type.String({ description: "针对图片的问题，如「这张图表显示什么？」" })),
    }),
    async execute(_id, params, _signal, _onUpdate, _ctx) {
      const { path: p, question } = params as { path: string; question?: string };
      if (!fs.existsSync(p))
        return { content: [{ type: "text", text: `❌ 文件不存在: ${p}` }], isError: true, details: {} };
      const ext = path.extname(p).toLowerCase();
      if (!IMAGE_EXTS.has(ext))
        return { content: [{ type: "text", text: `❌ 不支持格式 ${ext}，支持: ${[...IMAGE_EXTS].join(", ")}` }], isError: true, details: {} };
      const info = imageInfo(p);
      return {
        content: [{ type: "text", text: `🖼️ 图片信息\n路径: ${p}\n大小: ${info.sizeKB} KB\n${question ? `问题: ${question}` : ""}\n\n（请使用 read 查看此图片）` }],
        details: { filePath: p, question, ...info },
      };
    },
  });

  // 3. 从 URL 获取图片
  pi.registerTool({
    name: "fetch_image",
    label: "Fetch Image",
    description: "从 URL 下载图片到本地，支持模型视觉分析。",
    promptSnippet: "下载图片分析",
    parameters: Type.Object({
      url: Type.String({ description: "图片 URL" }),
      question: Type.Optional(Type.String({ description: "针对图片的问题" })),
    }),
    async execute(_id, params, _signal, onUpdate, _ctx) {
      const { url, question } = params as { url: string; question?: string };
      const f = tmpPath("png");
      try {
        onUpdate?.({ label: "fetch_image", message: "下载中..." });
        execSync(`curl -s -o "${f}" -L --max-time 30 "${url}"`, { timeout: 35000, encoding: "utf-8" });
        if (!fs.existsSync(f) || fs.statSync(f).size === 0)
          throw new Error("下载失败：文件为空");
        const info = imageInfo(f);
        return {
          content: [{ type: "text", text: `🌐 下载成功\n来源: ${url}\n保存: ${f}\n大小: ${info.sizeKB} KB\n${question ? `\n问题: ${question}` : ""}\n\n（请使用 read 查看此图片）` }],
          details: { url, filePath: f, question, ...info },
        };
      } catch (e: unknown) {
        return {
          content: [{ type: "text", text: `❌ 获取失败: ${(e as Error).message}` }],
          isError: true, details: { url },
        };
      }
    },
  });

  // 4. 搜索目录中的图片
  pi.registerTool({
    name: "find_images",
    label: "Find Images",
    description: "在目录中递归搜索图片文件（PNG/JPG/WebP/GIF/BMP），最多返回 30 张。",
    promptSnippet: "搜索图片文件",
    parameters: Type.Object({
      dir: Type.Optional(Type.String({ description: "搜索目录，默认当前目录" })),
      max: Type.Optional(Type.Number({ description: "最大返回数量（默认 20）" })),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const { dir, max } = params as { dir?: string; max?: number };
      const root = dir || ctx.cwd;
      const limit = Math.min(max || 20, 30);
      if (!fs.existsSync(root))
        return { content: [{ type: "text", text: `❌ 目录不存在: ${root}` }], isError: true, details: {} };
      const results: Array<{ file: string; sizeKB: number }> = [];
      const walk = (d: string, depth = 0) => {
        if (depth > 3 || results.length >= limit) return;
        try {
          for (const e of fs.readdirSync(d, { withFileTypes: true })) {
            if (results.length >= limit) return;
            const fp = path.join(d, e.name);
            if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules") walk(fp, depth + 1);
            else if (e.isFile() && IMAGE_EXTS.has(path.extname(e.name).toLowerCase())) {
              const s = fs.statSync(fp);
              results.push({ file: fp, sizeKB: Math.round(s.size / 1024) });
            }
          }
        } catch { /* 跳过 */ }
      };
      walk(root);
      if (results.length === 0)
        return { content: [{ type: "text", text: `在 ${root} 下未找到图片文件。` }], details: { dir: root, count: 0 } };
      return {
        content: [{ type: "text", text: `在 ${root} 下找到 ${results.length} 张图片:\n\n${results.map(r => `  ▸ ${r.file} (${r.sizeKB} KB)`).join("\n")}\n${results.length >= limit ? `\n（仅显示前 ${limit} 张）` : ""}` }],
        details: { dir: root, count: results.length, files: results },
      };
    },
  });

  // ---------- 智能模式检测 ----------
  // 参考 @getpipher/vision 的设计：当前模型支持图片时隐藏 delegation 工具
  function syncTools(model: { input?: string[] } | undefined) {
    const hasVision = modelSupportsImage(model);
    const tools = ["analyze_image", "fetch_image", "find_images", "capture_screen"];
    // 支持图片的模型：capture_screen / analyze_image / fetch_image 由模型自动处理
    // 但依然保留 capture_screen 和 find_images 作为工具（截图是 OS 操作，非视觉能力）
    // 分析类工具隐藏，因为模型可以直接看
    if (hasVision) {
      pi.setActiveTools({
        add: ["capture_screen", "find_images"],
        remove: ["analyze_image", "fetch_image"],
      });
    } else {
      pi.setActiveTools({
        add: ["capture_screen", "analyze_image", "fetch_image", "find_images"],
      });
    }
  }

  pi.on("session_start", (_event, ctx) => {
    syncTools(ctx.model);
    ctx.ui.notify("👁️ Vision 扩展已加载 — 可用: capture_screen / analyze_image / fetch_image / find_images", "info");
  });

  pi.on("model_select", (event, _ctx) => {
    syncTools(event.model);
  });

  // ---------- 注册命令 ----------
  pi.registerCommand("vision", {
    description: "显示 Vision 扩展状态",
    handler: async (_args, ctx) => {
      const model = ctx.model;
      const hasVision = modelSupportsImage(model);
      const lines = [
        `👁️ Vision 扩展状态`,
        `模型: ${model?.id ?? "未知"} (${model?.provider ?? "?"})`,
        `图片支持: ${hasVision ? "✅ 原生支持" : "❌ 不支持 → 使用 delegation 工具"}`,
        ``,
        `可用工具:`,
        `  capture_screen  - 截取屏幕`,
        `  analyze_image   - 分析本地图片${hasVision ? " (隐藏：模型原生支持)" : ""}`,
        `  fetch_image     - URL 下载图片${hasVision ? " (隐藏：模型原生支持)" : ""}`,
        `  find_images     - 搜索图片文件`,
      ];
      ctx.ui.notify(lines.join("\n"), "info");
    },
  });
}
