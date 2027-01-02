# Sidekick

[![CI on main](https://github.com/mehtapratik/sidekick/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mehtapratik/sidekick/actions/workflows/ci.yml) [![Code licence MIT](https://img.shields.io/badge/code%20licence-MIT-blue)](LICENSE)

Sidekick is an AI-assisted personal operating system designed to help you understand yourself, pursue your goals and improve through experience.

The design centers on three ideas.

- **Core Drive.** Sidekick would use everyday interactions to build and refine a model of your beliefs, values and personality.
- **Learning from experience.** Sidekick would help you compare your intentions, actions and results so you can adjust your approach.
- **Extensibility.** Letting you build your own apps is a longer-term goal beyond the first release.

Planned modules include Taxila for knowledge management, Factory for automation, War Room for planning and Zinsser for writing. Alter Ego is the planned AI assistant.

## Project Status

Sidekick is in early development. Public sign-ups are closed.

- **Completed:** Authentication, access control and API infrastructure.
- **In progress:** Synergy, the foundation that lets modules reference each other’s data.
- **Up next:** Taxila, the knowledge management module.

See the [implementation plan](content/docs/04-phases/living-plan.md) for the complete roadmap.

## Tech Stack

| Layer                         | Technology                                         |
| ----------------------------- | -------------------------------------------------- |
| Runtime                       | Node.js 24                                         |
| Web application               | Next.js 16, React 19                               |
| Documentation and public site | Astro 7                                            |
| Language                      | TypeScript 6.0                                     |
| Database                      | Supabase PostgreSQL 17                             |
| Authentication                | Supabase Auth                                      |
| ORM                           | Drizzle ORM                                        |
| UI and styling                | Mantine 9, CSS Modules                             |
| Rich text editor              | Tiptap (planned)                                   |
| AI integration                | Vercel AI SDK, Anthropic Claude (planned)          |
| Monorepo                      | Turborepo, pnpm 12                                 |
| Linting and formatting        | ESLint 10, Stylelint, Prettier                     |
| Testing                       | Vitest                                             |
| Continuous integration        | GitHub Actions                                     |
| Hosting                       | Vercel (web app), Cloudflare Workers (public site) |

## Common Commands

Run these commands from the repository root.

| Command                 | Purpose                                  |
| ----------------------- | ---------------------------------------- |
| `pnpm dev`              | Start the web app and documentation site |
| `pnpm build`            | Build all packages and apps              |
| `pnpm test`             | Run unit tests                           |
| `pnpm test:integration` | Run integration tests                    |
| `pnpm lint`             | Lint code                                |
| `pnpm lint:styles`      | Lint stylesheets                         |
| `pnpm typecheck`        | Check TypeScript types                   |
| `pnpm format`           | Format code with Prettier                |
| `pnpm prettier:check`   | Check formatting without modifying files |

See [CLI commands](content/docs/08-engineering/reference/commands.md) for database commands, test options and environment settings. Find coding standards and workflows in the [Engineering overview](content/docs/08-engineering/overview.md).

## Documentation

Visit [arkive.blog](https://arkive.blog) for product requirements, system design, implementation plans, decision logs and walkthroughs.

- [Getting Started](content/docs/09-guides/00-getting-started.md) — Explore the repository structure, terminology, documentation and development process.
- [Local Development Setup](content/docs/09-guides/01-local-development-setup.md) — Install dependencies, configure Supabase and run Sidekick locally.
- [Building Sidekick](content/docs/09-guides/02-building-sidekick.md) — Follow the walkthroughs to build Sidekick from scratch.
- [Implementation Plan](content/docs/04-phases/living-plan.md) — Explore the roadmap and track progress.

## Licence

- **Code** — [MIT](LICENSE)
- **Documentation and writings** — [Creative Commons Attribution-NonCommercial 4.0](content/LICENSE)
- **Fonts** — Each font has its own licence in [`apps/www/public/fonts/`](apps/www/public/fonts/).
