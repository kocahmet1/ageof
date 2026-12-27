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

Start as Türkiye with the town already built. Select a worker and press **Z** to control that
worker in the live city. You can also use the **3D Sokak** button or keep zooming in over the town.
With one worker selected in Türkiye, **U** activates Repair or the water tower on the corresponding tab.
The match continues while you explore. Use **E** near a door to go inside. Walk back through the
door to return to the street. The strategy map also lets you send a worker directly to a place.
To explore an interior without a worker, choose **İçeri bak**, press **F**, and move with **WASD**.

For a free walk, centre the map over town and press **F2**. Press **F2** again or scroll out to
return to the map at the new position.

| Control | Action |
| --- | --- |
| W / A / S / D | Walk relative to the camera |
| Hold Shift | Move faster |
| Drag the mouse | Look around |
| F | Switch between first and third person in the live city or during a visit |
| E | Interact with a nearby door or person in the live city |
| G | Call for help from nearby troops in the live city |
| R | Take control of a nearby worker or switch to a surviving worker after death |
| Esc | Release the pointer or return to the strategy map |

The close-up views need WebGL 2. High quality keeps the full detail setting. Auto adjusts resolution
to frame rate and Low skips the extra lighting and focus passes. The system setting for reduced
motion disables close-up focus blur. See the [material credits](public/assets/inside/materials/CREDITS.md)
for the sky, surface, skin and fabric sources.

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
