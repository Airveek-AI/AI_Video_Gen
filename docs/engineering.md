# Engineering notes

Official documentation reviewed December 11, 2026:

- **Next.js App Router:** Keep the route and wordmark server-rendered and isolate user input, refs, and browser APIs inside the editor’s client component tree. Colocate feature internals in non-route folders. [Project structure](https://nextjs.org/docs/app/getting-started/project-structure) · [Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components)
- **Tailwind:** Style components with utility classes and keep shared tokens in `@theme`. Build from mobile defaults, use breakpoint variants for the workspace, and size carousel columns with container query variants. [Utility classes](https://tailwindcss.com/docs/styling-with-utility-classes) · [Responsive and container variants](https://tailwindcss.com/docs/responsive-design)
- **TypeScript:** Keep strict checking and Next.js’s TS plugin. Generate Next’s route types before standalone type-checking, so it works on a clean checkout. [Next.js TypeScript documentation](https://nextjs.org/docs/app/api-reference/config/typescript)
- **pnpm:** Pin the package manager, commit one lockfile, and use a frozen install for reproducible local and CI installs. [pnpm CI guidance](https://pnpm.io/continuous-integration)
- **Lucide:** Use named imports so unused icons can be excluded from the bundle. The wordmark is artwork, not an interface icon. [Lucide for React](https://lucide.dev/guide/react/)

## Manual regression checklist

1. Hover or keyboard-focus Quick Class. The 32 px lime “Use Style” pill appears 8 px in from the bottom and sides of the tile.
2. Select Quick Class. Its thumbnail badge appears between Attach files and Add media, without moving the tools to a new row. Use the badge’s X to remove it. Repeat from View all.
3. Paste 25 lines. The composer grows to a 192 px text-area cap. Scroll in the text area, then continue at the scroll boundary: the workspace should stay still and the bottom controls should remain visible.
4. Scroll over the gallery after expanding the prompt. Workspace content should scroll, but the header and document scroll position should remain fixed.
5. Check phone, tablet, and desktop widths; scroll each carousel independently and check the gallery with keyboard navigation.

## Mobile reference

At 427 × 792, the mobile heading starts at y=88, template cards at y=202, and style tiles at y=334. Templates are 160 × 72 px; style tiles are 144 × 230 px. Both rows scroll horizontally while the prompt stays docked above the bottom safe area. At shorter heights, the vertical workspace can scroll behind the dock, with space to bring the bottom of the gallery above it. The desktop editor retains the in-flow composer and its carousel arrows.
