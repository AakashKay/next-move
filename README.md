# Next Move

Next Move is a chess training journal. Import public games from Chess.com or load a PGN, review critical decisions with Stockfish in the browser, and practice positions drawn from your own games. The coach uses your current games, clock records, reviews and puzzle results.

This source template starts empty. It contains no connected account, personal game archive, private lessons, hosted project, API keys, cloud AI service or unattended jobs.

## Run locally

Use Node.js 22.13 or later, npm, a recent browser with WebAssembly and a machine supported by the bundled Wrangler toolchain. The project uses TypeScript, React, Vinext, Vite and Cloudflare’s local D1 emulator. Open a terminal in the extracted folder containing package.json.

```sh
npm ci
npm run db:local
npm run dev
```

Open the loopback URL printed by Vite. No cloud credentials are needed. Keep the development server on 127.0.0.1. Everyone who can reach it shares one local identity. Do not expose it through a public tunnel, LAN or reverse proxy.

1. Enter your public Chess.com username. No Chess.com password is needed. The initial sync can reach up to three monthly archives. The app can check for updates on opening or refocusing the tab. You can also sync manually.
2. If the public feed is unavailable, use **Import PGN** in the game journal. Leave the tab open while Stockfish analyzes games. Only suitable positions produce puzzles.
3. Open **Coach**, answer a question on the board, and save a review. Check **Insights** and **Practice plan** as more games arrive.
4. Use **Account settings** to export a private JSON journal. Store it outside the repository.

The D1 binding is `DB`. Local state lives in `.wrangler/state`. Run `npm run db:local` again after pulling new migrations. If the app reports missing tables, stop the server and apply migrations from this same project directory. Deleting the state directory erases local data. Each username has its own journal within the local preview. Switching a username does not authenticate the player.

## Development and hosting

Use `npm run typecheck`, `npm run lint` and `npm run build` to check changes. The project does not contain a deployment command. Production builds deny journal access by default.

**Never host the local preview or enable remote access without authentication.** For a private Sites adaptation, start a fresh private project with its own D1 database and apply the migrations there. Use the platform's authenticated gateway and worker configuration. The optional adapter in `app/chatgpt-auth.ts` assumes that all incoming identity headers are stripped and replaced by a trusted gateway. Prevent direct access to the worker. Only after enforcing those controls, set the server binding `TRUST_SITES_GATEWAY` to `true` in that private deployment. On other hosts, replace the adapter with verified server-side authentication. Keep account settings scoped by identity and journal records scoped by both identity and handle. Confirm that anonymous requests are refused and two independent accounts cannot see one another’s notes.

For a fresh GitHub repository, start with these extracted files only. Review all staged files before sharing. Keep databases, exports, PGNs, credentials, connection settings and deployment identifiers out of version control. Public Chess.com games are fetched by username and cached locally. Stockfish runs inside the browser. The app does not send games to an external language model.

## Credits and redistribution

- Stockfish.js 19 Lite, single-threaded, from the npm release 19.0.2, is provided under GNU GPL v3. See [engine notices, exact source links and build instructions](public/engine/SOURCE.txt) and [GPL text](public/engine/Copying.txt). Preserve those notices and provide recipients access to the complete corresponding source and build scripts when distributing binaries.
- Chess piece artwork by Colin M. L. Burnett is included as SVG source. See [credits](public/pieces/CREDITS.txt) and [GPL text](public/pieces/LICENSE.txt).
- DM Sans is provided under the [SIL Open Font License](public/fonts/OFL.txt).
- Third-party software retains its respective licenses. The dependency versions are pinned in package-lock.json. No additional open-source license is assigned here to the original journal code. The rights holder should choose a compatible license before public distribution.

Next Move is independent of Chess.com.
