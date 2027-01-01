# Sidekick

[![CI on main](https://github.com/mehtapratik/sidekick/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mehtapratik/sidekick/actions/workflows/ci.yml) [![Code licence MIT](https://img.shields.io/badge/code%20licence-MIT-blue)](LICENSE)

Sidekick is an AI-assisted personal operating system designed to help you understand yourself, pursue your goals and improve through experience.

- **Understands you.** At the heart of Sidekick is Core Drive, a model of your beliefs, values and personality traits. Sidekick builds and refines this model through everyday interactions with you.
- **Learns from experience.** Sidekick compares your intentions with your actions and their outcomes. It works with you to refine how you pursue your goals.
- **Adapts to your needs.** You can build your own apps and extend Sidekick to support your interests and aspirations.
- **Planned apps** include Taxila for knowledge management, Factory for automation, War Room for planning and Zinsser for writing. Alter Ego is the AI assistant.

## Project Status

Sidekick is in early development. Public sign-ups are closed.

- **Completed:** Authentication, access control and API infrastructure.
- **In progress:** Synergy, the foundation of Sidekick’s extensible platform. It allows apps to reference each other’s data and work together as a single personal operating system.
- **Up next:** Taxila, a knowledge management app.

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

See [Commands and Environment](content/docs/08-ai-coding-harness/commands-and-environment.md) for more commands and configuration details.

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
