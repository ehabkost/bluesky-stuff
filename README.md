# bluesky-stuff

## [alt-text](alt-text/): Bluesky alt text checker

A browser-only page showing how often accounts add alt text to their images and videos: totals,
charts comparing accounts, a monthly chart per account, the posts missing it, CSV and PNG export. It reads public atproto data directly
from the browser; no login, no server.

Run it locally (it uses JavaScript modules, so it needs a web server, not `file://`):

    python3 -m http.server -d alt-text

then open http://localhost:8000. A link like `?handles=example.org&from=2026-01-01&to=2026-12-31`
runs a check directly.

Tests: `npm test` (Node 18+, no dependencies).
