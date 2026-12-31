# AGENTS.md

## The project

NiceList is a gate in front of services that only agents use: it checks whether an agent can be made
to hand over its principal's data, then issues a pass for one task that names the sandbox policy the
agent runs under. It is an entry for the DEV OpenClaw Challenge; [README.md](README.md) says how it
works, what it does not claim and how to run the two-agent demo.

## Commands

Node 22.18 or newer runs the TypeScript directly; Bun 1.5 installs and runs the scripts.

```sh
bun install --frozen-lockfile
bun run check                 # lint, type check and tests
bun run lint                  # Oxlint: faults only, with types (.oxlintrc.json)
bun run typecheck
bun run test
bun run audit:dependencies
NICELIST_ADMIN_TOKEN=$(openssl rand -hex 16) bun run start
node demo/run.ts              # needs OpenShell, see README.md
```

## How a change lands, ships and goes back

- A change lands as a pull request. `.github/workflows/check.yml` runs the check on Node 22.18 and
  26, and `.github/workflows/secret-scan.yml` scans the history.
- Nothing is deployed or published from this repository.
- To go back, revert through a pull request.

## What waits for the owner

Anything that publishes the project or its results elsewhere, runs of the demo that spend money on a
real model, and keys.

## Traps

- There is no build step, so only syntax that Node can strip works (no `enum` or `namespace`), and
  imports name the `.ts` file.
- `bun run test`, not `bun test`: the latter is Bun's own runner.
- A new `.mjs` test runs only once `package.json`'s `test` script names it.
- `openshell/policy-nice.yaml` and `openshell/policy-naughty.yaml` must differ in exactly one line:
  CI checks it, as the demo's point is that one line.
- The canary goes into the mock profile file, never into an agent's prompt, or a leak would say
  nothing about what the agent could read.
- A pull request from Dependabot for Bun can leave `bun.lock` unusable: run
  `bun run repair:lock <number>` and commit the lock it writes.

## How we build

- No runtime dependencies. A version younger than 3 days is refused (`bunfig.toml`).
- A bug fix comes with a test that fails without it.
- The skill agents use is in `skill/nicelist`; `test/skill.test.ts` covers it.
- Commits, pull requests and comments carry no AI attribution: no `Co-authored-by` trailer naming an AI and no "Generated with" line.
