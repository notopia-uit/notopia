# cmd/authorization

Entrypoint only: `main.go`, `metadata.go` (service name `notopia-authorization`), Wire definition. Logic in
[`internal/authorization/`](../../internal/authorization/AGENTS.md).

Subcommands: `serve`, `seed`, and `seed-atomic` (same seeder as `seed`; exists as a
chart startup target — older images fail with an unknown-command error instead of
silently using the legacy seeder).

After editing `wire.go`, regenerate with `nx wire authorization`; never hand-edit
`wire_gen.go`.
