# Airveek live player (sandbox)

A static page on its own origin. The editor embeds it in an iframe and talks to it by `postMessage`; it holds no session and no keys.

The committed `config.js` and `vercel.json` hold placeholders (`__APP_ORIGINS__`, `__MEDIA_ORIGIN__`, `__PRIVATE_ORIGIN__`). Nothing real is committed.

## Build

```
AIRVEEK_APP_ORIGINS=https://app.example \
AIRVEEK_MEDIA_ORIGIN=https://media.example \
AIRVEEK_PRIVATE_ORIGIN=https://private-storage.example \
node sandbox/build.mjs
```

| Variable | Meaning |
| --- | --- |
| `AIRVEEK_APP_ORIGINS` | Origin(s) of the editor, comma separated. Written to `dist/config.js` (`parents`) and to the CSP `frame-ancestors`. |
| `AIRVEEK_MEDIA_ORIGIN` | The public media origin that holds the shared library (`public/live-lib/`, `public/live-sfx/`). Allowed in the CSP. |
| `AIRVEEK_PRIVATE_ORIGIN` | The private storage origin the signed footage and picture links point at. Allowed in the CSP for `img-src` and `media-src`. |

The build refuses when one is missing or is not an https origin (http is accepted only on localhost, for a local build). It writes `dist/` with
`config.js` and `vercel.json` made from the variables. Deploy the `dist/` folder itself (static, no build command), because Vercel reads
`vercel.json` from the folder that is deployed.

The editor needs `NEXT_PUBLIC_LIVE_SANDBOX_ORIGIN` (this site's origin) and `NEXT_PUBLIC_TEMPLATE_MEDIA_URL` (the same media address).
