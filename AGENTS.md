# Agent Guidelines

Bundle-specific rules for `@miorin/dsh-sidebar-shortcut-swap`, supplementing the enclosing workspace `AGENTS.md`,
`AGENTS.local.md`, `plugins/AGENTS.md`, and `.agents/skills/`.

## Scope

This bundle provides a stateless button, in its detail page and in General Settings,
that swaps the current left and right sidebar toggle shortcuts on demand.
The [maintenance guide](docs/README.md) records the slot placement, swap/rollback rules, and verification.

## Documentation and locales

- Read [DESIGN.md](DESIGN.md) before changing product behavior, and index implementation notes
  and verification records in [docs/README.md](docs/README.md).

## Structure and boundaries

- Update the read-only `atlas/settings.json` detail declaration when the public metadata changes.
