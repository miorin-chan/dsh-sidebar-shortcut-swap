# Flipped sidebars

[简体中文](README.zh.md)

Swaps the default `sidebar.left.toggle`
and `sidebar.right.toggle` shortcuts once both commands still use unmodified defaults without conflicts.

Custom bindings, existing conflicts, and platforms where either command has no default binding are left untouched.
The swapped bindings stay editable in **Keyboard shortcuts**, and disabling the plugin does not undo a completed swap.
To restore the factory shortcuts:

1. Disable **Flipped sidebars**.
2. Clear the left sidebar shortcut in **Keyboard shortcuts**.
3. Reset the right sidebar shortcut to default, then reset the left sidebar shortcut to default.

Requires DeepSeek Harness 0.2.2-rc.5 or newer.
In Visual Atlas, this plugin is off by default and can be enabled independently.
To install it separately, run `pnpm install` in the checkout and choose the directory in **Plugins → Add plugin**.
Use only one of these installation methods per profile.

[Project documentation](docs/README.md)
