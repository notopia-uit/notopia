# Monorepo

Manged with Nx. Package manager: pnpm (use ./pnpm-workspace.yaml), go (single go.mod for all packages), mise, buf

## Structure

```
api/                            # OpenAPI spec (one dir per API surface)
  common/                       # Shared responses, securitySchemes (OIDC, Oauth2)
  note/                         # note service spec    -> Go server (oapi-codegen)
  billing/                      # billing service spec -> Go server (oapi-codegen)
  document/                     # document service spec -> NestJS server (openapi-generator)
  share/                        # Cross-service event/DTO schemas -> @notopia-uit/api-share-gen
  bundled/                      # Redocly output (generated, do not edit)
proto/                          # Protobuf definitions
  note/, authorization/, billing/
apps/                           # JS/TS applications
  ai/                           # AI chat and assistant service (NestJS, AI SDK) (nx: ai)
  document/                     # Document service (NestJS) (nx: document)
  search-worker/                # Search worker (NestJS) sync to meilisearch (nx: search-worker)
  web/                          # NextJS (nx: web)
  api-web/                      # OpenAPI Spec rendered with Scalar React (nx: api-web)
  test-editor/                  # Blocknote editor sandbox (nx: test-editor)
packages/                       # JS packages
  api-document-nestjs-server/   # NestJS server codegen from OpenAPI spec, using openapi-generator
  api-gen/                      # Frontend API client codegen from OpenAPI spec, using heyapi/openapi-ts
  api-share-gen/                # Types for cross-service events, generated from api/share
  lib/                          # Shared code, blocknote model, yjs helpers,...
  lib-server/                   # Shared server-side (node-only) code
  pb/                           # Protobuf generated code, use grpc, protovalidate
  ui/                           # React UI components, using shadcn/ui (@notopia-uit/ui)
docs/                           # VitePress docs in src/; agent guidance and non-rendered AI materials outside src/
  src/developer/story/          # Engineering stories and project write-ups
cmd/                            # Go services (entrypoint only: main.go + wire)
  note/                         # Note service (nx: note)
  authorization/                # Authorization service (nx: authorization)
  authorizationfixtures/        # Authorization dev fixtures: memberships (nx: authorizationfixtures)
  billing/                      # Billing service, Stripe (nx: billing)
  notefixturegen/               # Dev fixture generator (fake notes from Obsidian vault)
  billingfixtures/              # Billing dev fixtures (nx: billingfixtures)
internal/                       # Internal Go packages (the actual service code)
  note/
  authorization/
  authorizationfixtures/
  billing/
  notefixturegen/
  billingfixtures/
pkg/                            # Go packages
  api                           # Code gen from oapi-codegen
  common                        # Including commonhttp, commonconfig, commonhandler
  helper
  logging
  metadata
  otel
  pb
```

## Technologies

### API

- Redocly to bundle and join yaml spec to json
- Scalar render joined spec, mock server
- openapi-generator generate NestJS server code
- heyapi/openapi-ts generate frontend API client code (typescript, react-query, nextjs)
- oapi-codegen generate Go server code (gin, strict server)
- API/Contract change should come from API spec in `api` and `proto`, run `nx gen api` and `nx gen proto` to generate code

### Docs

- Code first, docs later
- Use cases, architecture, class, diagrams and explanation
- Logic, api (openai, grpc), helm chart
- Update docs when change code, or add new feature

### Frontend

- Use shadcn component as much as possible, install in `packages/ui`, the package name is `@notopia-uit/ui`
  - Example: `shadcn add button -c @notopia-uit/ui`
- Use Tailwind CSS, try to avoid writing custom css and color
- If you wish to read nextjs documentation (new nextjs version, not the old you have been trained),
  read in `node_modules/next/dist/docs/`, vercel have bundle all documentation in next package, you can read it offline

### Go

- Do not run `go generate`, because we don't mange tool via go tool, but via mise. Stick with nx targets
- Wiring is google/wire: edit `wire.go`, run `nx run {service}:gen:wire`, never hand-edit `wire_gen.go`.
  Each package exposes `var ProvideX = NewX`
- Services are DDD + CQRS: layering, command/query rules, domain vs app models, sqlc split are in
  [`docs/src/developer/conventions/go-clean-architecture.md`](./docs/src/developer/conventions/go-clean-architecture.md) (read before writing Go service code);
  concrete layout in [`internal/note/AGENTS.md`](./internal/note/AGENTS.md)
- Shared building blocks (config, `Cmd`/`Query`, gin, otel) are in [`pkg/`](./pkg/AGENTS.md)
- Go 1.26: `new(value)` / `new(fn(...))` returns a pointer; Go 1.27 supports generic methods on structs
- Prefer testify for testing, mockery if need interface mocking (list only necessary interfaces)
- SQLC custom plugin for dynamic query at runtime <https://raw.githubusercontent.com/vtuanjs/sqlc-gen-go/refs/heads/main/README.md>
- If a (pointer?) struct implement an interface, add e.g. `var _ Interface = (*Struct)(nil)`
- Do not wrap small/obvious logic (error handling, simple mapping) into a function, inline it for readability

### JS

- Scripting, adhoc, single testing can be written in Typescript and be called with node directly

### Messaging

- Redpanda (Kafka API). Go services publish through a Watermill **transactional outbox**, so
  domain writes and event publishes commit together; NestJS services publish/consume
  directly with `@nestjs/microservices`
- Topic naming: `events.integration.{service}.{aggregate}.{event}`
- Cross-service payload types are defined **once** in `api/share/`, never retyped per service

### Service-to-service

- Public traffic enters through Traefik, which validates the Authentik JWT and injects user
  headers. Go reads the user via `commonhttp.GatewayUserAuth()`; NestJS uses `UserGuard` +
  `@User()`. The `apps/document` websocket is the exception — it validates a JWT itself
- Internal calls are gRPC (`proto/`). Never call another service's public REST API internally

### Infrastructure

- Including Identity Provider (Authentik), API Gateway (Traefik), Object Storage (RustFS), and other services.
  Read [AGENTS.md](./deploy/compose/AGENTS.md) for details

### AI

- `apps/ai` serves workspace assistant chat and BlockNote AI using AI SDK v6 and an
  OpenAI-compatible model endpoint. Configure providers through `NOTOPIA_AI_LLM_{BASE_URL,API_KEY,MODEL}`;
  keep credentials in `apps/ai/.env.local`.
- Note, authorization and billing gRPC enforce workspace access and AI allowance; Meilisearch
  supplies committed note content. Dedicated Redis stores quota, throttling and assistant continuations.
- Editing runs in the browser's authorized collaborative editor, with Accept/Discard review and a
  separate Commit. Server tool calls must recheck access; do not trust model-supplied workspace IDs.
- Read [`apps/ai/AGENTS.md`](./apps/ai/AGENTS.md) before changing the service and
  [`apps/ai/HOW_TO_ADD_TOOLS.md`](./apps/ai/HOW_TO_ADD_TOOLS.md) before adding tools.
  Service setup and OpenRouter/OpenCode configuration: [`docs/src/services/ai/`](./docs/src/services/ai/index.md).

## Nx

- Targets:
  - build
  - dev: run in development mode, continuous
  - start for nextjs style
  - serve: run the built
- Run `nx lint {projectName} --fix` to apply oxlint fix for those typescript projects
- Run `nx lint {projectsName}` for golangcilint for those go projects (especially in `cmd/` dir)
- Should run lint whenever changing code
- Run `nx` directly, not need to via `pnpm exec nx`

## Seed vs Fixtures

- **seed**: mandatory data the app needs in every environment, prod included (reference data,
  default plans, role→permission matrix). Must be idempotent. `just seed`
- **fixtures**: fake data for local development only (demo workspaces, notes, memberships,
  documents, search index content). `just fixtures` (runs seed first)
- Per-service recipes: `just fixtures-note|fixtures-document|fixtures-search`. New services
  follow the same naming: `seed` target for mandatory data, `fixtures` target for dev fake data

## General Rules

- Temp file must be go into `./tmp/{projectName}`, avoid writing to `/tmp/` when things need to be persisted
- While writing code, try **not to write unnecessary comments** into code
- There are many `*.env*` file, which contains safe local development environment variables. Only `*.env.local*` can contain sensitive environment variables, and should be gitignored
- Do not run `npx`, or `npx tsc`. Prefer using `pnpm dlx`, `pnpm exec`, `tsc`
- If something is not worth to code/fix, but might have issue in the future, then comments
- Prefer breakline for human readable, over one-line; code, naming convention over saving token because human still maintain the source code
- Do not swallow errors/exceptions in code, always log, or throw/return to caller
- Constant/enum Some over hard string (e.g. concurrency `VND`, `USD`, or others), easier for expansion, testing, type safety
- Maintainable over fast, technical debt

### Superpowers

- By default, no use `brainstorm`, `writing-plans`, … by superpowers if human not ask for
- Skip unnecessary, not worth, obvious cases testing for faster, resources CI savings
- Not need to write full code, can use `…`, skip imports, mapper code, or write comments to note expand the code more while writing;
  agents later can fill in the details, but should not skip important logic

### Git

Before commit, make sure to:

- Use conventional commit, with brief detail enough body
- Run `nx lint {projectName} --fix` to apply oxlint/golangcilint fix
- If introduce JS dependencies, use pnpm workspace catalog

<!-- CODEGRAPH_START -->

## CodeGraph

In repositories indexed by CodeGraph (a `.codegraph/` directory exists at the repo root), reach for it BEFORE grep/find or reading files when you need to understand or locate code:

- **MCP tool** (when available): `codegraph_explore` answers most code questions in one call — the relevant symbols' verbatim source plus the call paths between them, including dynamic-dispatch hops grep can't follow. Name a file or symbol in the query to read its current line-numbered source. If it's listed but deferred, load it by name via tool search.
- **Shell** (always works): `pnpm exec codegraph explore "<symbol names or question>"` prints the same output.

If there is no `.codegraph/` directory, auto init with `pnpm exec codegraph init`
<!-- CODEGRAPH_END -->
