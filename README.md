# Flipped sidebars

[简体中文](README.zh.md)

Adds a stateless **Swap shortcuts** button in both the plugin detail page and **Settings → General** (directly
under **Keyboard shortcuts**).

Enabling the plugin never changes your shortcuts automatically.
Each click reads the live bindings of `sidebar.left.toggle` and `sidebar.right.toggle` at that moment and swaps them
in native **Keyboard shortcuts**—whether they are factory defaults, custom bindings, or one bound and one unset.
Clicking again swaps the current pair back.
The plugin stores no state of its own; disabling it only hides the button and leaves your saved bindings untouched.

When both commands are unset, already identical, conflicted, or unreadable, the button stays disabled and explains why.

Requires DeepSeek Harness 0.3.0-alpha.1 or newer (`<0.3.1-0`).
To install from a source checkout, run `pnpm install --frozen-lockfile`, then choose the directory
in **Plugins → Add plugin**.

[Project documentation](docs/README.md)
