# Hot Wheels Virtual Garage & Showreel

A mobile-first PWA for a young collector: photograph a car, let AI identify it, and it appears as a turning 3D model in the showroom. Watch its showreel, or race it round a loop track against another car from the garage. No accounts. The collection lives only on the phone (IndexedDB).

Vite + React + Tailwind + Three.js, plus two Netlify Functions: one asks Gemini which car it is, one has Tripo build the 3D model.

## Deploy to Netlify

This app is a sub-folder of its repository, so **Base directory** is the one setting you must not skip.

1. Get a Gemini API key at <https://aistudio.google.com/apikey>, and set a spending or quota limit on it: the site has no login, so anyone who finds the address can use the scanner.
2. In Netlify: **Add new project > Import an existing project**, and pick this repository and the branch to deploy.
3. Set **Base directory** to `hot-wheels-garage`. The build command (`npm run build`), publish directory (`dist`) and functions directory come from `netlify.toml`.
4. Under **Environment variables** add:
   - `GEMINI_API_KEY`: your key. Tick **Contains secret values**.
   - `GEMINI_MODEL` (optional): defaults to `gemini-helium`, falling back to `gemini-3.5-flash-lite`.
   - `TRIPO_API_KEY` (optional): switches on real 3D models, see below. Tick **Contains secret values**.
5. Deploy. After changing a variable later, trigger a new deploy, because values are fixed per deploy.

Without a key everything except AI identification still works, using "Type it in myself".

> **Before you switch the scanner on:** Google's Gemini API terms have required users to be 18+ and have not allowed the API in apps directed at under-18s. On the free tier, submitted photos may also be used to improve Google's products. Check the [current terms](https://ai.google.dev/gemini-api/terms).

## Real 3D models (optional)

Every scan gets a toy 3D car at once, in the shape and colours of the real one. That needs no key and costs nothing. With a [Tripo](https://developers.tripo3d.ai) API key, the app then builds a real model from the photo: first a clean studio picture without the hand and the background, then the 3D model. It takes a few minutes, carries on after the app was closed, and replaces the toy car by itself.

- **Cost:** Tripo is prepaid. A textured model was listed at 30 credits ($0.30), plus roughly 5 to 20 credits for the clean picture; check their [current prices](https://developers.tripo3d.ai/en/pricing).
- **Limits:** no more than `MAX_3D_MODELS_PER_MONTH` models (default 40) per calendar month, counted from the Tripo account. If that count cannot be read, nothing is started. The prepaid balance is the final limit. "Build again" also counts.
- **Privacy:** the car photo is sent to Tripo. Camera metadata such as location is removed first.
- **Age:** Tripo's [developer terms](https://developers.tripo3d.ai/en/terms) ask for a parent's permission for minors, so a parent should own the account.
- A model that faces the wrong way can be turned with **Turn it round** on the car's card.

## Put it on the phone

Install it **first**, then add cars: on iPhone the installed app and Safari keep separate storage.

- iPhone: open the site in Safari, Share, **Add to Home Screen**.
- Android: open it in Chrome, menu, **Add to Home screen** / **Install app**.

On iPhone the ring/silent switch can mute the engine sounds.

## Backups

Settings > **Export Backup** saves a `.json` file with every car, photo and 3D model (videos are optional). **Import Backup** merges it into the garage on any phone. There is no copy anywhere else, so export now and then.

## Develop

```bash
npm install
npm run dev                        # app only; scanning falls back to manual entry
cp .env.example .env               # add your key, then:
npx netlify-cli dev                # app + the identify-car function
npm test
npm run build
```

| Path | What it is |
| --- | --- |
| `netlify/functions/identify-car.mjs` | Calls Gemini; the only place that key is used |
| `netlify/functions/make-3d.mjs` | Calls Tripo, one short step at a time |
| `src/lib/builder.ts` | Runs those steps from the phone and saves the model |
| `shared/car-schema.mjs` | Cleans car details from AI, forms and backups |
| `src/three/ShowroomEngine.ts` | The 3D showroom |
| `src/three/LoopEngine.ts` | The loop track, for the race and the showreel |
| `src/three/toyCars.ts` | The built-in toy cars |
| `src/components/Showreel.tsx` | The 14-second showreel |
| `src/lib/db.ts` | IndexedDB storage |
