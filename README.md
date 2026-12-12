# Airveek AI Video Generator

Airveek is a responsive video editor demo based on [VEED AI](https://www.veed.io/ai), built with the Next.js App Router, Tailwind CSS, TypeScript, and self-hosted Inter.

## Run locally

Use Node.js 22.13 or newer and pnpm 11.25.0 (pinned in `package.json`). If you use Corepack, enable it with `corepack enable`.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open http://localhost:3000. Use `pnpm test`, `pnpm typecheck`, and `pnpm build` to validate the project. The production build writes a static export to `out/`.

## Project layout

- `app/page.tsx`: server-rendered route entry.
- `app/_components/`: editor state, prompt composer, styles, carousel, tutorial, and reusable dialogs.
- `app/_lib/`: typed preset data, media-file helpers, and email authentication.
- `app/globals.css`: global tokens and base accessibility styles. Component layouts use Tailwind utilities.
- `public/`: local style thumbnails and tutorial poster.

The submission view is a local demo, and files never leave the browser. The app supports passwordless email sign-in, but it does not generate video. The tutorial and hover previews stream reference clips from VEED’s public media URLs.

See [engineering notes](docs/engineering.md) for the official guidance behind the refactor and a manual regression checklist.

## Email sign-up and login

The static site ships with two entry points that open the same email-only modal. To enable real verification, follow [Email authentication setup](docs/email-auth.md). With auth unconfigured, the modal does not send email, create accounts, or simulate a login.
