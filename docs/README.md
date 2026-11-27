# 倒反天罡维护说明

- [产品设计](../DESIGN.md)：问题定位、目标体验、边界与成功标准。

[英文用户说明](../README.md)与[中文用户说明](../README.zh.md)记录使用方法与三步还原流程。

## 换键机制

快捷键仍由原生 `sidebar.left.toggle` 和 `sidebar.right.toggle` 命令执行。插件注入 `shortcuts` 服务，
等待原生配置就绪与目录（需在 `dsh.client.inject` 预加载 `@deepseek-ai/dsh-client-ui-sidebar-right`）完成注册后，
仅当两条命令均为未修改默认绑定且无冲突/异常时，提交带修订号的交换事务。

由于原生编辑 API 每次只修改一条命令，插件先清空左栏键位，再依次设置右栏与左栏键位；
若首步返回 `stale` 或 `not-ready` 会重新调度，若后续步骤失败则会逆序重置自己已完成且尚未被用户并发改写的中间步骤。
交换成功后使用同设备原生持久化设置并停止监听，停用插件不撤销已保存的键位。

## 验证

运行 `pnpm install --frozen-lockfile`、`npm test` 和 `npm run check`。
从工作区根运行 `node tools/new-dsh-plugin/cli.mts --check plugins/dsh-sidebar-shortcut-swap`。
升级 DSH 后，在一次性 profile 验证默认键位对调、自定义键位保留、停用不回写以及按三步说明可无冲突还原。
图标检查浅色和深色下 36 px 与聚合列表中 15 px 的辨识度，确认与 `dsh-subtle-sidebar`、外观 Atlas 风格协调。
