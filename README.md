# Bingo Draw

A simple 75-ball bingo caller built with Next.js and SQLite. Draws are saved automatically, and each number is called at most once per game.

## Sample online app

Link: https://bingorollingdraw.vercel.app/


## Requirements

- Node.js 20.9 or later
- npm

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Play

- Select **Draw a number** to start a five-second rolling animation and call the next number.
- Use **Sound on/off** to control the browser-generated sound effects.
- Create a custom winning pattern by selecting spaces on the 5×5 player guide. The center is always free; the pattern is saved in this browser.
- The board shows called numbers and the order they were drawn.
- Select **New game** to clear the current game.

Locally, game data is stored in `data/bingo.sqlite`, created automatically on first run. On Vercel, the test deployment stores it in `/tmp` because the app filesystem is read-only. Vercel may discard temporary data or run multiple isolated instances, so games there are not durable or shared. Use a hosted database such as Turso for persistent games.

## Commands

```bash
npm run dev    # Start the development server
npm run build  # Create a production build
npm start      # Run the production server
npm test       # Run bingo logic tests
```

The draw API is available at `/api/draw`: `GET` reads the game, `POST` draws a number, and `DELETE` resets it.
