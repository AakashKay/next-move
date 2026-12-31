# Next Move

**[Try the live demo at play.cyntostudio.cloud](https://play.cyntostudio.cloud/)**

Next Move turns your chess games into a personal practice plan. Enter a public Chess.com username or import a PGN. You can start without an account, invitation or API key.

## Try a training session

1. Select **Analyze my games** to import up to 50 recent standard games from the last three available monthly archives. Leave the tab open while Stockfish works through them.
2. Open **Coach** to explore a recurring mistake. Replay a position and predict the opponent’s reply before checking the engine line.
3. In **Puzzles**, solve positions from your games. The trainer skips positions without a clear exercise.
4. Open **Practice plan** for the next drill. Use **Insights** to compare results and keep track of what you want to work on next.
5. In **Sparring Twin**, choose a focused drill or full game. Read the objective first, use progressive hints or **Coach me during play**, and review the scored pressure tests separately from practice moves. Retry missed positions and revisit them through spaced practice.

## Privacy and saving

- **Public games.** Anyone can look up a public Chess.com username. This gives them access to public games only. The feed sends the username and sync option to the server, which requests public archives from Chess.com.
- **Local analysis.** Stockfish runs in your browser. PGN files, journal notes, goals, puzzle results and passphrases stay on your device. To work with PGNs alone, choose **Import PGN** and skip **Sync games**, which looks up the player name online.
- **Temporary sessions.** A new tab starts empty. Refreshing or closing a temporary session clears its progress.
- **Optional saving.** Choose **Save on device** to encrypt the journal in this browser. Use a separate passphrase of at least 10 characters. On a shared device, choose **Lock journal** before leaving.
- **Returning.** Choose **Unlock saved journal** in the same browser profile at the same site address. Enter the username and passphrase. Clearing site data removes the journal, and forgotten passphrases cannot be recovered. JSON exports contain private notes in plain text.

## Run locally

Use Node.js 22.13 or later, npm and a browser with WebAssembly, IndexedDB and Web Crypto support.

```sh
git clone https://github.com/AakashKay/next-move.git
cd next-move
npm ci
npm run dev
```

Open the local URL printed by Vite. The public edition needs no database or environment secrets.

## Verify the build

```sh
npm run typecheck
npm run build
```

The app uses TypeScript, React, Vinext and Vite. Deploy over HTTPS with a compatible Worker runtime for the public game feed. Keep deployment configuration, local browser data, personal exports and credentials out of version control.

## Credits and redistribution

- Stockfish.js 19 Lite, single-threaded, from the npm release 19.0.2, is provided under GNU GPL v3. See [engine notices, exact source links and build instructions](public/engine/SOURCE.txt) and [GPL text](public/engine/Copying.txt). Preserve those notices and provide recipients access to the complete corresponding source and build scripts when distributing binaries.
- Chess piece artwork by Colin M. L. Burnett is included as SVG source. See [credits](public/pieces/CREDITS.txt) and [GPL text](public/pieces/LICENSE.txt).
- DM Sans is provided under the [SIL Open Font License](public/fonts/OFL.txt).
- Third-party software retains its respective licenses. The dependency versions are pinned in package-lock.json. The original journal code has no additional open-source license.

Next Move is independent of Chess.com.
