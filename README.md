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

## Walking around the Turkish town

Start as Türkiye with the town already built. Point at a street and keep zooming in, or centre the camera
over the town and press **F2**. The street view follows the simulation. You can watch the workers and
townspeople while walking freely. Leave with **Esc**, **F2** or the mouse wheel to return to the map
at your new position.

To walk as a worker inside a place, select the worker on the map and right-click the destination.
During a visit, use **F**, **Göz hizası** or zoom all the way in. Press **F** again to return to the
outside camera. With no worker selected, the first-person camera can explore the place on its own.

| Control | Action |
| --- | --- |
| W / A / S / D | Walk relative to the camera |
| Hold Shift | Move faster |
| Drag the mouse or use arrow keys | Look around |
| Esc | Return to the strategy map |

The close-up views need WebGL 2. High quality keeps the full detail setting. Auto adjusts resolution
to frame rate and Low skips the extra lighting pass. Turn off camera shake to remove walking sway.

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
