# 倒反天罡维护说明

- [产品设计](../DESIGN.md)：问题定位、无状态按需交换体验、边界与成功标准。
- [英文用户说明](../README.md)与[中文用户说明](../README.zh.md)：安装入口与使用方式。

## 换键机制与入口

快捷键仍由原生 `sidebar.left.toggle` 和 `sidebar.right.toggle` 命令执行。
插件注入 `shortcuts`、`locale` 和 `slots` 服务（并在 `dsh.client.inject` 声明 `@deepseek-ai/dsh-client-ui-sidebar-right`
以确保右侧栏命令已注册），启用时不自动写入任何快捷键，也不持久化自有状态。

客户端通过两个原生插槽提供同一套无状态交换控件，并实时订阅 `shortcuts.config` 与 `shortcuts.catalog` 显示两侧当前键位：

- 插件详情页：`plugins.bundle.config`（键为 `@miorin/dsh-sidebar-shortcut-swap`，仅 `view === 'page'` 渲染），
  使用 `@miorin/dsh-plugin-knobs-ui` 与 `@deepseek-ai/dsh-client-ui-primitives` 遵循工作区设置面板样式规范。
- 通用设置交互分组：`settings.general.group.interaction.item`（`id: 'dsh-sidebar-shortcut-swap'`，`order: 25`），
  紧接原生「快捷键」行（`order: 20`）下方，沿用通用设置卡片行排版、分隔线与按钮样式。

点击交换按钮时，[swap.ts](../src/client/swap.ts) 读取点击瞬间的实时绑定与配置档覆盖状态：

- 两侧均已绑定且不同：先清空左侧栏（释放原左键），再把原左键写入右侧栏，最后把原右键写入左侧栏（3 步）。
- 一侧已绑定、另一侧未绑定：先清空已绑定一侧，再写入另一侧（2 步）。
- 两侧均未绑定、相同、存在冲突/异常或配置未就绪/不可读：禁用按钮（不可读或冲突时提示检查），零写入。
- 首步遇到无关修订号变更且两侧绑定与覆盖态均未变化时，仅按最新修订重试一次；若任一侧已被外部改动则中止并提示重核。
- 后续步骤失败或插件卸载时，按逆序仅回退本轮已改动且未被外部并发覆盖的命令，
  依据点击前的覆盖态精确选择 `set`（恢复原自定义覆盖）或 `reset`（恢复默认继承）。

`atlas/settings.json` 提供只读 `detail` 声明，使独立 Atlas Profile 可直接跳转到本插件详情页。

## 验证

运行 `pnpm install --frozen-lockfile`、`npm test` 和 `npm run check`。
从工作区根运行 `node tools/new-dsh-plugin/cli.mts --check plugins/dsh-sidebar-shortcut-swap`。
升级 DSH 后，在一次性 profile 的浅色/深色主题及宽/窄屏下验证：

1. 启用插件零写入，插件详情页与「设置 → 通用设置」交互分组均可见实时键帽与交换按钮。
2. 点击一次互换左右侧栏当前快捷键，再点一次换回；在原生「快捷键」中自定义其中一项后，点击仍互换最新实时键位。
3. 一侧清空时点击可把另一侧键位移过去，再点一次移回；两侧均清空或存在冲突时按钮禁用。
4. 停用插件后两处按钮消失，已保存的原生快捷键保持不变。
