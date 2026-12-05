# Living Great Wave

Step into Hokusai's *Under the Wave off Kanagawa* and sail it.

The page opens on Hokusai's own print hung on a wall. Press **Step into the painting** and the printed water begins to heave. A scalloped, inked line of foam washes across the sheet, the living sea is behind it, and you are at the helm of a fishing boat with a great wave bearing down and Mount Fuji on the horizon. From there you can follow a story, *Under the Wave*, or sail an endless, living sea as you please. At the end of the story the sea washes back off the sheet, and you are looking at the print on the wall again.

The print is the only picture. It is the Metropolitan Museum of Art's public-domain scan, at its full 3859 × 2594 pixels. Everything else is generated in the browser with **WebGPU** and **Web Audio**: the sea, sky, coast, boats, people and every sound, with no models, textures, sound files or runtime libraries. One HTML file of about 3.2 MB (almost all of it the print), playable offline.

![The classic view](screenshots/view-1.jpg)

## The story: *Under the Wave*

Last autumn a great wave took your father. His fast-boat is yours now, along with what he owed on it to Otoku the fish broker, and a crew that has not decided whether to trust you at the helm. Then an old painter, Iitsu, and his daughter Oei come to the village. He has drawn water for sixty-five years and calls all of it dead: "a wave drawn by a man standing on a beach". He wants to be taken out among the great waves, close enough to see what one is doing.

The tale is short and complete:

| | |
|---|---|
| Main quest | about 9 minutes |
| Four side stories | about 10 minutes more |
| A full run | 15 to 20 minutes, after which the endless sea opens |

Every beat is built on the sea itself, and the whole tale is framed by the painting. It is printed in full woodblock colour from start to finish; the light and the weather set each scene's mood, the way a publisher re-inked the same blocks for a new edition.

**The main quest.**

1. **Last autumn.** A memory, at dawn under a rosy sky: your father's last day. As the great wave makes up the sky comes down to slate and the rain begins.
2. **The village.** Spring, in broad morning light. You row across the cove to the fish market, where Otoku names the debt and the painter makes his offer. He has drawn water lying still for seventy years, and wants to see it move.
3. **The first wave.** Out past the point, at midday, you lie off the curling end of a great wave as it comes on. Time slows, the wave rears up, and the eye draws back off the boat's quarter, so the boat and her crew lie small in the foreground with the wave towering over them, as the print has its boats. Then the moment is held quite still while the old man looks: the spray hangs, and a carver's stroke passes out over the picture from the curl, the key block cutting deeper behind it. "For one breath it stood still, and it was still running. That is the thing to draw." A page turns, and you are home.
4. **The ride.** When you are ready, and not before, you take him out again in the late afternoon and ride a great wave along its face. Halfway through, the moment holds again: the boat comes round broadside, low on the face under the hanging lip, and the day goes to the evening glow, a gold and rose sky and the red sun going down. It is framed as the print is, from beyond the curling end of the crest, with Fuji small beneath.
5. **Under the wave.** "That is the picture." The living sea washes back off the sheet into Hokusai's print, and the camera pulls out of the frame onto the wall where you began.

Both wave tasks are forgiving. A mark on the water shows where to wait, not where the wave is: off the curling end for the first, square before the face, bow east, for the ride. If a wave goes by, a ride is lost early, or nothing happens for 45 seconds, Tome or Iitsu calls out a tip and another great wave makes up nearby and comes for the boat. Each miss widens the window a little, and after two falls the ride only needs four seconds. The story cannot stall at sea.

The two wave tasks were timed at real speed. A bot (`npm run realplay`) rowed out with real key presses, steering only by the mark and the hints. On the finished build the first great wave took 66 seconds from the quay, with one wave missed, and the ride took 55 seconds, ending with a 5-second ride and no falls. In two runs shortly before, the bot fell once first and the ride took 62 seconds. Reading at a person's pace, the main quest comes to about eight minutes.

**The side stories** open once you are back ashore, in the afternoon. Each shows off one of the sea's systems:

- **Otoku's order.** Follow the plovers to the season's first bonito and bring her eight, fresh. This is the fishing: lie among the shoal and the crew take them as the fast-boats did, on pole and line, each fish swung over the gunwale in a burst of foam. The shoal runs twice before she has her eight.
- **Gonza's wager.** Race the rival helmsman out through the gate beyond the east point. You win by rowing hard, and a great wave carries you faster. A strip at the foot of the sheet shows both boats on the course.
- **Jinbei's cup.** Tome asks you to pour a cup for your father at the gate beyond the west point. A squall comes down on the way, with crossing rain, a forked red-gold lightning as Hokusai cut it, and a heavier sea. As you pass through, the boat drifts on and lies beyond the gate, the eye drops back to frame it between the posts with Fuji behind, and the sky clears while Tome tells you about your father's last day.
- **A picture for Sen.** Sen, on the jetty with a paper pinwheel, wants a picture of a great wave, close. Pull a print with `E` (the finished sheet is lifted off the block before your eyes) and bring it to her. This is the print system.

They are marked with red seals over the people who have something to ask. They are listed under the goal while they are open, and cost nothing to leave.

| | | |
|---|---|---|
| ![Last autumn, at dawn](screenshots/story-prologue.jpg) | ![The cove in the morning](screenshots/story-cove.jpg) | ![Otoku at the market](screenshots/story-market.jpg) |
| ![Among the great waves](screenshots/story-seeking.jpg) | ![The wave](screenshots/story-the-wave.jpg) | ![The moment held](screenshots/story-held.jpg) |
| ![Ashore, in the afternoon](screenshots/story-ashore.jpg) | ![A squall at the west gate](screenshots/story-squall.jpg) | ![Gonza's wager](screenshots/story-race.jpg) |
| ![The ride](screenshots/story-ride.jpg) | ![Under the lip, in the evening glow](screenshots/story-under.jpg) | ![Back into the print](screenshots/story-into-print.jpg) |

**The people.** Jinbei, your father, appears only in the prologue. The others:

- **Tome**, bow oar, who rowed with him.
- **Kichi**, stroke oar, who thinks he should have the helm.
- **Otoku**, who holds the debt.
- **Gonza**, the rival helmsman.
- **Iitsu**, the painter: rude, funny and seventy-one.
- **Oei**, his daughter, who knows his moods better than he does.
- **Sen**, a child on the jetty who is never without a pinwheel.

Each speaks with a name slip, a red seal and their own koto note. Conversations on shore hold the boat and the eye closes in on the speaker. Remarks at sea pass by themselves while you row. Speak to people on the quay with `E`, even when the story does not need them. The goal is written at the top of the sheet, and a red diamond marks where to go; off screen it waits at the edge with an arrow. The debt is kept at the bottom right.

The tale saves after each step. The wall offers **Continue the story** and **Begin the story again**. **The endless sea** opens once the story has been told; the wall then shows how long the tale took and how many side stories were done. In the endless sea afterwards the village remembers: Otoku, Gonza, Sen, the painter and his daughter each have a word about the finished print.

The coast is part of the endless sea too. In free play the village stands south of the open water, with its jetty, market, nets, pines, headland shrine and stone lantern. The two gates stand off the points.

| | |
|---|---|
| ![The village](screenshots/village.jpg) | ![The market quay](screenshots/village-quay.jpg) |

## The endless sea

| | | |
|---|---|---|
| ![The opening wall](screenshots/opening.jpg) | ![The sea washes across the print](screenshots/entering-1.jpg) | ![At the helm](screenshots/view-2.jpg) |
| ![The claw](screenshots/view-3.jpg) | ![Evening glow](screenshots/hour-dusk.jpg) | ![Moonlit sea](screenshots/hour-night.jpg) |
| ![Red Fuji](screenshots/hour-dawn.jpg) | ![Sudden shower](screenshots/storm.jpg) | ![Fuji through the gate](screenshots/play-torii.jpg) |
| ![Among the bonito](screenshots/play-shoal.jpg) | ![Riding toward the curl](screenshots/play-ride.jpg) | ![The blue hour](screenshots/hour-blue.jpg) |

There is no ending, no clock and nothing you must do. There is a good deal you can do:

- **Ride the great waves.** Turn the bow the way a great wave runs and it takes the boat: you race along its face toward the curl, the lip closing behind you. Steer along the crest to stay high, down the wave to drop toward the trough. Where your boat meets a wave, the wave lies down into a low ridge of round humps, fringed with foam and small claws, so you can also simply row over.
- **Find the bonito.** White plovers wheel over the shoals. Lie among the fish and the crew swing them aboard on their poles, barred flanks flashing, each one a note climbing the scale, until the shoal goes down and the birds scatter.
- **Head for the red on the horizon.** Torii stand far out in the open sea, the surf breaking round their feet. Row between the pillars and a temple bell sounds; any storm passes. (Touch a post and she glances off it.)
- **Watch the day turn.** Nine minutes take the sea from broad day through an evening glow, a moonlit night, an hour printed in blues alone, and a red-Fuji dawn. Storms blow up with Hiroshige's slanting rain, lightning and a heavier sea.
- **Pull prints.** `E` prints what is in front of you and files it in an album of thirty-six views, under the rarest view the sheet shows: Fuji beneath a great wave, plovers under the moon, a ride in the rain. The empty pages carry hints. Prints are kept in the browser and can be saved as images.

## Play

Open `index.html` in a browser with WebGPU (current Chrome, Edge or Safari). It works from disk, offline, and from GitHub Pages as is.

| Key | |
|---|---|
| `W` `A` `S` `D` / arrows | row and steer |
| Mouse (click to capture) | look around |
| `Shift` | row hard |
| `E` | speak / go on to the next line; pull a print |
| `1` `2` | choose a reply |
| `Enter` / `Tab` | save the last print / open the album |
| `C` | helm or following camera |
| `T` / `R` | turn to the next hour / call up or send off a storm (endless sea) |
| `1`–`6` | six fixed viewpoints (endless sea; the moment is held, `Space` lets it move) |
| `Space` | go on to the next line; hold or release time |
| `F` / `B` | 60-second fly-through / the same flight as a benchmark |
| `H` / `M` / `N` | performance stats / mute / music |
| `Esc` | settings (graphics: Auto, Low, Medium, High) |

Touch: drag on the left half to row and steer, on the right half to look; tap to go on in a conversation.

## How it is made

- **The print on the wall, and the way in.** Hokusai's print is decoded once at start-up, with every smaller size of it made ahead with good filtering, so it stays crisp on the wall and sharp when the camera is close. The "sheet camera" frames the living sea as the print does, with Fuji where Hokusai put him, and the sea holds still at that moment until the way in begins. The sheet swells past the edges of the screen first, while its printed water heaves (held still at the sheet's border, so the edge never smears). Then a scalloped foam line washes across it from the lower left, printed as the print's own foam is: cream, inked at both edges, with a band of pale blue shadow inside and white spray thrown ahead onto the sheet. Behind it is the 3D view, through that same camera cropped to wherever the sheet lies. The camera then flies on to the boat. At the end of the tale the sea washes back off the sheet the way it came. The wall returns at once, right up to the sheet's edge, and while the two show together the living sea carries the sheet's own age, so it never looks pasted on.
- **Great waves that really curl.** Each breaker is a shark-fin heightfield bent forward like a beam, so the lip overhangs a hollow face. Curl strength travels along the crest and breathes. On the face the bands taper away under the claws into a deep, nearly solid blue.
- **Hokusai's foam.** The foam line hangs in big uneven lobes edged with short hooked claws, each a neck swelling to a round tip with a bud on one side, carrying a pale-blue tone inside one ink contour. The crest is built in carved tiers: shoulders that billow, caps cut with flat *mizuiro* shapes, and instanced 3D claws with open sky between their talons. Spray is printed as round drops of bare paper. Where a sea breaks over its own back, or a storm tears it, the white is combed into lace with blue veins running through it, never left as a blank slab.
- **Boats in the water, not on it.** The sea is pressed down inside each hull. Round her it throws her shadow as one dark cut shape, heaps a two-tone collar along the planks, peels two combs of curling foam off the stem and draws the wake astern as two inked ribbons that climb a wave's face behind her. Each oar blade bites a dark pocket and drives a crescent of white before it. Close under the helm's eye these marks are carved finer: the collar is combed into short threads, the bow wave breaks into a chain of curling heads, and each splash is cut into hooks with blue gouges through them. Held under the lip she ships her oars.
- **Woodblock printing as a render pass.** Flat pigments, then key-block lines wherever depth or pigment region changes (with a carver's wobble), paper showing through dark pigment, washi fibre, and rain as ink hairlines.
- **A held moment.** At each of the tale's two great moments the sea all but stops, and the printing pass sends a carver's stroke out over the picture from the curl: behind its ragged front the key-block line runs heavier and blacker for a while, then eases back as the moment lets go.
- **Light for each scene.** The story fixes the hour for every scene and lets the weather in where it matters: the prologue's Red Fuji dawn going to slate and rain, broad day in the village and at the first wave, a squall at the west gate, and the late day going to the evening glow under the ride's lip.
- **A coast.** The land is a height field shaped as a cove between two headlands. It is printed as Hiroshige prints hills: graded greens deepening into a darker band along the ridge, fields terraced along the contours, some twenty thousand woodcut trees standing in woods (each a two-tone cut-out drawn on one instance), pines on the skyline, lanes in the paper's own tone, and bars of mist across the far hills. The houses vary: most are thatched, some of the better ones are tiled, some have a lean-to shed, and on the slope each stands level on a stone platform. The market quay and its water stair are laid up in fitted field stone, no two blocks alike, with weed on the lowest tread. The surf comes in as a cream sheet over a second one in ice blue, each with its own scalloped edge. The coast gives the cove a lee, so the sea there lies nearly flat and is printed in broad quiet bands and short brushed ripples. Great waves never come inshore.
- **People.** Figures are built from a few rounded forms with ink faces and white collars, each with their own silhouette and bearing: Otoku's hands on her hips, Gonza's folded arms, Iitsu hunched over his sketchbook, Oei with her pipe, Sen big-headed with a tuft tied in red. They turn to watch a boat that comes close.
- **The story engine.** Each step of the tale is a short async function that waits on the world: a conversation, a remark in passing, a condition such as "the boat lies off the end of a great wave". A remark that misses its moment goes unsaid.
- **The climax.** At the climax the sea slows almost to a stop, the chosen great wave rears up with one unbroken crest, and the camera narrows toward it. CPU and GPU see the same wave, so the boat rides it too. Held under the lip, she comes round broadside and never sits steeper than about 30 degrees, however steep the water; the water still breaks white round her hull, and the ridden wave's own fishing boats and the far torii keep out of the picture while it is framed.
- **A sea you can sail.** Eight Gerstner swells plus the great waves, evaluated identically on CPU and GPU, so every boat, bird and fish rides the surface you see. Sea state follows the weather.
- **One palette, re-inked.** Hours and storms are pigment sets blended on the CPU, as a publisher would reprint the same blocks in new colours. Sun, moon, stars and lightning are flat shapes in the sky shader.
- **Sound.** All synthesised. The sea is a bed of weight, a wash that breathes with the swell, the roar of the nearest breaker (placed where it stands) and the hollow resonance that opens round a boat under the lip; crests come down with a thud, a long tearing body and fizz. The boat slaps, creaks, groans and slams, and her eight oars are heard on every stroke. The score is for koto and shamisen (Karplus-Strong strings), shakuhachi, taiko, temple bell and clappers in the In scale: a theme for the wave, and music that follows the village, the open sea, the waiting, the ride, the race, the squall and the night. Ambience ducks under speech, closes down behind the paper on the wall and goes far and dull while a moment is held.

The world is endless and reproducible: waves, shoals and torii come from hashing a grid, and birds and fish are functions of the clock.

## Performance

Measured with the built-in benchmark (`B`, or `npm run bench -- --size 1920x1080`), which flies a fixed 60-second path through a full day and a storm: Apple M1, Chrome, High, 1920×1080, 4× MSAA. The finished build was run on mains power in turn with the version this pass started from, each run waiting for the machine to fall quiet.

| Build | Runs | Average | Stutters | GPU time |
|---|---|---|---|---|
| This one | 4 | 59.9 to 60 fps | none in three runs, 5 in one | 11.5 to 12.0 ms, median 11.8 |
| The version this pass started from | 3 | 59.9 to 60 fps | 0, 1 and 6 | 11.7 to 12.3 ms, median 11.7 |

The two cost the same, within the scatter from run to run. A round just before was disturbed: three of its seven runs, two of this build and one of the other, all in one four-minute stretch, fell to between 27 and 53 fps and are left out. Its remaining runs gave 11.6 and 12.3 ms for this build (0 and 1 stutters) and 11.9 and 12.8 ms for the starting version (0 and 34).

Rain, crest tiers, hull marks, woods and much else had pushed the finished picture to 14.4 ms. It was brought back without giving any of them up:

- Each mark a hull makes on the water, each ripple in the bay, each fleck of spray and each bank of mist is now worked out only where it can show. Twelve posed frames compared pixel by pixel came out the same, but for a few dozen faint pixels in one.
- Each vertex of the sea now works out its surface once for all three points of its normal, past about 85 m every other ring of the open sea is folded away, and the dense great-wave mesh is used within 240 m. These shift only fine ripple far off.

Benchmark with the charger connected: on a low battery Chrome caps the frame rate at 30 fps, and the GPU figure rises with it.

The wall print is decoded once, at start-up. Resolution adapts continuously to hold 60 fps, but never drops when the GPU is not the bottleneck. **Auto** also steps between tiers. The whole sea is one instanced radial strip plus one instanced patch per visible great wave. The village, its people, birds, fish and torii share one instance buffer, and nothing is allocated per frame on the GPU.

## Build from source

```sh
cd source
npm install          # esbuild and playwright-core, build-time only
npm run build        # writes ../index.html (about 3.2 MB, almost all of it the embedded print)
npm run build:readable
npm run capture      # six viewpoints -> ../screenshots (headless Chrome, real WebGPU)
npm run gallery      # the full set: wall, transition, viewpoints, hours, storm, play
npm run story        # plays the whole tale, main quest and side stories, from the wall back onto the wall
npm run realplay     # the two wave tasks at real speed, steered by the mark: times and misses
npm run play         # smoke test of the endless sea (opens it as a told save would): rows, prints, turns the hours
npm run bench        # run the benchmark and print the numbers
```

```
source/
  template.html        page shell, opening wall, settings, album, dialogue, styles
  build.mjs            bundles src/ and embeds the print into the single index.html
  assets/great-wave-large.jpg  Hokusai's print, the Met's full-size public-domain scan: embedded
  assets/great-wave.jpg  the same impression, smaller: embedded if the large one is missing; the critic's reference
  src/
    main.js            clock, camera, input, the way in, play, UI
    story.js           the tale: cast, every line, the main quest, the four side stories, Gonza's race
    shore.js           the coast as a function of position: land height, the lee, collisions
    village.js         the land, houses, jetty, market and quay, pines, shrine, and the people
    waves.js           the sea as a function of time (CPU copy of the wave maths)
    weather.js         the day cycle, storms, sun and moon, sea state
    palette.js         pigments for each hour and for storms
    boat.js            buoyancy, steering and wave riding; fishermen placement
    life.js            shoals, plovers, leaping fish, torii, loose drops
    album.js           the thirty-six views and the finished print sheets
    audio.js           Web Audio soundscape and generative score
    views.js           the six viewpoints, the fly-through, the print-matching camera
    renderer.js        WebGPU setup, pipelines, per-frame draw
    meshes.js          sea grids, foam claw, boat and crew, bird, fish, pole and line, torii and its surf
    claws.js           the carved foam motifs the great waves are crowned with
    quality.js         tiers and the resolution governor
    shaders/common.js  uniforms, noise, wave functions, woodblock water shading (WGSL)
    shaders/scene.js   sea, great waves, claws, spray, boats, creatures, land, sky and Fuji (WGSL)
    shaders/post.js    the printing pass: ink, paper, rain, the carver's stroke over a held moment, the print giving way (WGSL)
  tools/capture.mjs    captures and benchmark runner (headless Chrome)
  tools/story.mjs      plays the whole tale through
  tools/realplay.mjs   plays the two wave tasks at real speed, by the mark and the hints
  tools/play.mjs       smoke test of the endless sea
```

URL parameters:

| Parameter | Effect |
|---|---|
| `?play=1` | skips the wall and starts the endless sea |
| `?story=ashore` | enters the tale at a step: `wake`, `toMarket`, `toSea`, `ashore` or `ride` |
| `?play=1` (again) | the endless sea is always reachable this way, story told or not |
| `?view=3&capture=1` | holds viewpoint 3 with the UI hidden; add `&hour=0.6&storm=1` to pose the sky |
| `?bench=1` | starts the benchmark |
| `?quality=low\|medium\|high\|auto` | sets the graphics tier |
| `?stats=1` | shows performance stats |

## How the picture was checked

Frames were captured from a real browser (headless Chrome with real WebGPU) and reviewed by an independent model acting as an art critic. It saw only the images and the original print, never the code.

The endless sea went through six rounds before the story existed (likeness to the print reached 7 out of 10).

The first act then went through four rounds. Its proof world (an uncoloured key-block village, since removed: the tale is now in full colour throughout) rose from 5 to 7.5, the village and people from 4 to 6, its climax from 4.5 to 6, dialogue and HUD from 7 to 8.5, and cleanliness from 4.5 to 6. One finding was a real bug of long standing: dotted ink lines on calm water, which came from the foam field at the sea mesh's seams. They were very probably the "faint ink hairlines on open water" of the earlier rounds, and the bug is fixed.

The complete tale then went through two rounds on a twenty-two-frame set. The set ran from the wall through every beat of the main quest and the side stories, back onto the wall, plus a fixed viewpoint to catch regressions. Scores out of 10:

| | First | Second (final build) |
|---|---|---|
| The proof and blue-only worlds | 7 | 7.5 |
| The coast, village and people | 5.5 | 6 |
| The showcase moments (first wave, ride, return into the print) | 5.5 | 6.5 |
| Dialogue, quests and HUD | 8 | 8.5 |
| Cleanliness | 5.5 | 6 |
| "A painting turned into a game", wall to wall | 7 | 7.5 |

Three more rounds (13 to 15) looked at a version whose wall print was drawn by the engine itself, since replaced by Hokusai's own. They took the way in from 4.5 to 7.5 and the ride from 4 to 6.5.

Then the real print went back on the wall, and the whole tale went into full colour, its moods set by the light and the weather. Four rounds (16–19, with Rounds 18–19 judged independently by Gemini 4 Hydrogen High) evaluated that on an eighteen-frame set from the wall back onto the wall (plus close-ups), scored out of 10:

| | Round 16 | Round 17 | Round 18 | Round 19 |
|---|---|---|---|---|
| The wall print and the way in | 5.5 | 7.5 | 7.5 | **8.0** |
| The story's scenes in full colour | 5 | 6.5 | 6.5 | **7.5** |
| The first wave, held | 5 | 7 | 7 | **7.5** |
| The ride's climax | 4.5 | 7 | 7 | **7.5** |
| The ending | 5 | 7.5 | 7 | **8.5** |
| Cleanliness | 4.5 | 7.5 | 7.5 | **8.0** |

Between Rounds 16 and 17:

- The sheet swells past the screen's edges before the sea washes across it, so no sliver of mat or wall shows. The wash is printed as the print's foam is: cream with a pale blue shadow band and white spray thrown ahead.
- The first wave is framed off the boat's quarter, so her hull and crew lie in the foreground with the wave towering over them.
- At the climax the boat sits broadside and low under the lip at about 30 degrees, instead of standing on her nose, with foam breaking round the hull.
- Two long-standing bugs were found and fixed. The "bright sliver by the oars" was the foam round the hull, hidden by sinking it, which only works where the sea covers it. And every exactly upright post had been invisible: the jetty's piles, the quay's fenders, the lantern posts and the headland lantern's shaft. That is why the jetty's lamp seemed to float.
- The face's stripes end in a deep band at the wave's foot instead of kinking into the trough.
- The hills are clean graded green, the houses vary and sit on banks of earth, the mist bands are uneven flat bars, the cove's ripples no longer run off toward the horizon like road markings, and spray drops are smaller and rounder.

Between Rounds 17 and 19:

- **Great Wave crest, claws, and barrel ribs.** Replaced smooth crest ribbons with undulating upper-arch billows, lightweight two-pronged hooked 3D talons, unified two-tone (`P_FOAM` + `P_PALE`) scalloped foam without noisy interior 1 px hairlines, and varied-width Prussian-blue barrel ribs sweeping into the curl with crisp needle-tapered woodblock tips.
- **Climax boat integration.** Seated Oei cleanly inboard, wrapped the hull in a continuous two-tone 3D scalloped waterline collar, and parted the cobalt barrel ribs into a recessed dark-indigo water cradle beneath the hull.
- **Print-to-sea & ending transitions.** Upgraded the wipe into asymmetric leaning Hokusai surf lobes that fade softly over open upper-right sky as a wet *bokashi* wash, kept the ending reverse-wash opaque over the wave and Fuji sky, and timed the pullback so the full framed print centers symmetrically on the seigaiha wall.
- **Village, hillsides, and market quay.** Removed ruler-straight terraces and steep-slope perched cottages; nestled the hamlets on wide stone *ishigaki* platforms with downhill hedges and mid-slope pine groves over layered Hiroshige contour hillsides; added coopered cedar *oke* tubs, woven baskets, two white-plastered *kura* storehouses, and faceted sea crags; and split the quay stone courses cleanly around three dry stone steps with no submerged sliver.
- **Squall atmosphere, torii & UI.** Replaced uniform rain with three wind-gusted, tapered Hiroshige rain curtains attenuated over the cockpit; tilted both torii surf collars to match the local wave slope so both pillars stay grounded in heavy swell; toned down bow spray droplets; and styled the objective and side-story list as woodblock-ruled cartouches with mid-dot separators.

A final pass followed Round 19. It was checked by the same model that built it, frame by frame against the print, and carries no independent score:

- **Crest and foam.** Carved cap tiers and shoulder billows replaced soft shading, pinholes in the claws were closed, spray is round drops of bare paper, and storm foam is combed into lace.
- **Boats in the water.** The sea is marked round every near hull (dark shadow, torn two-tone collar, bow wave, one continuous wake), spray claws rise at the stem, a wet strake seats the planks, and a boat tied up lies empty with her oars shipped. The sea is now pressed down only under the lid that hides it, which removed a saw-toothed waterline.
- **Catching a wave.** A boat rowing flat out could hang for ever at the toe of a great wave, and one just caught could drop straight off again. She is now taken as she rows, and the wave holds her while she settles onto its face. After a miss the waiting mark stays put instead of running ahead of the boat.
- **The wave you row over.** Where a great wave lies down for the boat, its ridge now goes in round humps under a torn cream cap, cut along the middle with one ice-blue course and hung with small claws, instead of a single ruled edge.
- **The way in and out.** The claws in the breaker that crosses the sheet are thrown at uneven heights, sizes and angles, so they no longer read as rows.
- **Fixed on the way.** A pulled print's title slip cut shorter than its second line, torii posts passing through the deck, a pale thread by the torii, small white crosses in the foam, a white chevron lying under a moored bow, quest markers printed over the objective slips, a long objective running over the side-story list (and leaving an empty slip as it faded), small foam claws left floating where an eased wave had drawn its foam back, far plovers printed as black specks in the sky, a broad white sheet of foam beside the boat on the open swell, flat pale slabs, laths and egg-shaped blots where the boat's own foam lay close under the helm (worst in the squall), a blank sheet of surf on the beach by the quay, and the passengers' seats, which blocked the helm's view of the crew (they now ride in the bow).
- **Coast and people.** The village was rebuilt at two levels of detail, with a fitted field-stone quay and a coursed water stair, terraced fields, some twenty thousand woodcut trees, a beach whose surf comes in as uneven tongues and lace, and Sen redrawn as a child.
- **The gates.** The surf about each pillar is recut as heaped heads of water that part into hooked talons, the pillar's tide-line block became a snug bound shoe, and the cup at the west gate has its own framed shot.
- **Play and sound.** Pole-and-line bonito fishing, a race strip against Gonza, forked red-gold lightning in the squall, and a rewritten procedural score and soundscape.

Subtle items remaining for any future polish pass:

- Wake strokes on the dead-calm water of the cove are flatter than those on the open sea.
- The shipped oars of a moored boat lie in a very regular rank.

Play and performance were checked separately:

- `npm run story` plays the whole tale (main quest and all four side stories, wall to wall) by key presses with no console errors.
- `npm run realplay` plays the two wave tasks at real speed: the first wave in 66 seconds with one miss, the ride in 55 seconds with a 4.9-second ride and no falls.
- `npm run play` covers the endless sea, with no console errors.
- `npm run bench -- --size 1920x1080` on the finished build gave 60 fps, no stutters and 11.5 ms of GPU time (see Performance above for the spread over several runs).

The final captures are in `screenshots/`.

## Credits and licence

Code: MIT. After Katsushika Hokusai's *Under the Wave off Kanagawa* (about 1831), a public-domain work. The print on the opening wall is the Metropolitan Museum of Art's open-access scan of its impression (JP1847, H. O. Havemeyer Collection), released into the public domain; the smaller copy supplied with the project brief is the same impression. The painter Iitsu is a character after Hokusai, who signed this print with that name; Oei is after his daughter, Katsushika Ōi, herself a painter. Structure inspired by [abyssal-garden](https://github.com/Noniv/abyssal-garden).
