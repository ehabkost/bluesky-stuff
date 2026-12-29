# bluesky-stuff

## [Alt text checker for Bluesky](https://ehabkost.github.io/bluesky-stuff/alt-text/)

Code: [alt-text/](alt-text/)

A browser-only page showing how often accounts add alt text to their images and videos: totals,
charts comparing accounts, a monthly chart per account, the posts missing it, CSV and PNG export. It reads public atproto data directly
from the browser; no login, no server.

## [Before the block, for Bluesky](https://ehabkost.github.io/bluesky-stuff/blocks/)

Code: [blocks/](blocks/)

For each individual block an account has made, the last things the blocked account publicly posted or
reposted at it before the block (in the last 3 days unless you change that), its last replies to accounts the blocker follows, and the last
things it posted to anyone. It is context, not the reason for a block. Results are not saved, exported or
put in the address. For accounts that ask not to be shown to logged-out visitors, only times and links
appear: no name or post text.

**Do not use it to harass, target or pile onto anyone, or to get others to.**

## Running locally

The pages use JavaScript modules, so they need a web server, not `file://`:

    python3 -m http.server

then open http://localhost:8000/alt-text/ or http://localhost:8000/blocks/. For the
checker, a link like `?handles=example.org&from=2026-01-01&to=2026-12-31`
runs a check directly.

After changing a script, run `npm run stamp` so browsers don't mix old and new files.

Tests: `npm test` (Node 18+, no dependencies).

## License

[MIT](LICENSE)
