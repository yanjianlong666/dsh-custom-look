# dsh-custom-look

给 **DeepSeek Harness（DSH）** 的界面定制插件：**壁纸** + **开机动画**，完全走官方插件扩展点，零核心代码改动，卸载即恢复默认。

- 壁纸：内置渐变选择 / 本地图片上传，面板自动半透明毛玻璃，设置落盘、重启不丢
- 开机动画：启动时铺满窗口播放片头，开关与时长（1–10s）可配，右上角「跳过」

## 一键安装

DSH 桌面端（Windows / 你的 desktop profile）：

```bash
npx -y @deepseek-ai/dsh plugin --profile desktop add github:yanjianlong666/dsh-custom-look
```

Web 端：

```bash
npx -y @deepseek-ai/dsh plugin --profile web add github:yanjianlong666/dsh-custom-look
```

也可以在 DSH 界面「插件 → 添加插件」里直接填：

```
github:yanjianlong666/dsh-custom-look
```

装完**重启应用**（DSH 的模块解析表在启动时构建），进「设置 → 壁纸与开机动画」即可配置。

> 想钉定版本、保证可复现，用 commit：`github:yanjianlong666/dsh-custom-look#<sha>`。

## 功能

### 壁纸
- 6 套内置渐变（极光 / 深海 / 森林 / 日落 / 石墨 / 樱粉），点选即用
- 上传本地图片（JPG / PNG / WebP / GIF / AVIF / BMP），保存在 `$DSH_HOME/storages/dsh-custom-look/wallpapers/`
- 适配方式：裁切铺满 / 完整显示
- 面板不透明度、壁纸模糊、暗化遮罩三档滑块，实时预览
- 最近使用历史，一键回切

### 开机动画
- 启动播放全窗口片头：二次元 **DeepSeek 娘**立绘（鲸鱼元素蓝白配色）+ 漂浮发光粒子，片尾渐隐进入界面
- 开关、时长（秒）、「跳过」按钮均可配
- 设置页内置「预览」按钮，立即重播

## 实现原理

- **宿主半边**（`index.js`）：`inject=['webServer']`，`ctx.webServer.register({kind:'exact', path, handler})` 注册 `/state` `/upload` `/wallpaper` 三条 loopback 路由，偏好持久化到 `$DSH_HOME/storages/dsh-custom-look/state.json`。
- **浏览器半边**（`client.js`）：`window.__ModuleLoader__.load(...)` 免构建格式；壁纸用 `z-index:-1` 背景层 + `ctx.theme.overrideTokens()` 把主画布/侧栏改为半透明；设置页经 `ctx.slots.inject('settings.section', ...)` 注入。
- **卸载**：`overrideTokens` 返回的 disposer 与 `ctx.effect` 清理会全量还原界面，无残留。

## 兼容性

- 在 **DSH 0.2.0-rc.2**（Windows 桌面端）上开发与验证。
- DSH 处于开发者预览期，内部契约可能变化；升级后请重新验收。
- 毛玻璃依赖 `ctx.theme.overrideTokens`；旧版缺失时自动降级（壁纸仍可用）。

## 许可证

[MIT](./LICENSE)
