# ageof

A real-time strategy game for the browser in the manner of Age of Empires II, with a present-day Turkish
district town as one of its sides. Workers can be followed into the kıraathane, cafés, shops, homes, the market
and the sports grounds. Written in TypeScript with PixiJS; the close-up places use their own WebGL2 renderer.

## Playing it

You need [Node.js](https://nodejs.org) 22.18 or newer.

```
npm install
npm run build
```

Then start `Play.cmd` on Windows, or run `npm run preview` and open the address it shows. After changing the code,
run `npm run build` again, because `Play.cmd` plays the built game in `dist`.

## Working on it

| Command | What it does |
| --- | --- |
| `npm run dev` | runs the game and reloads it as you edit |
| `npm test` | runs the tests |
| `npm run build` | checks the types and builds `dist` |

| Folder | What is in it |
| --- | --- |
| `src/sim` | the rules: units, buildings, economy, combat, computer player |
| `src/render` | drawing the map |
| `src/town` | the plan of the Turkish town and which building holds which place |
| `src/inside` | the places seen from close by, loaded only when somebody goes in |
| `src/ui`, `src/styles` | menus, panels and cards |
| `src/audio` | sounds and voices |
| `public/assets` | finished pictures, rooms and people |
| `raw_sprites` | the pictures the sprites are cut from |
| `scripts` | the tools that made the art; see the README files in `scripts/town` and `scripts/inside` |
| `tests` | the tests |
