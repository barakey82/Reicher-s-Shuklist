# Hot Wheels Virtual Garage & Showreel

A mobile-first PWA for a young collector: photograph a car, let AI identify it, park it in a neon 3D showroom and watch its showreel. No accounts. The collection lives only on the phone (IndexedDB).

Vite + React + Tailwind + Three.js, plus one Netlify Function that talks to Gemini.

## Deploy to Netlify

This app is a sub-folder of its repository, so **Base directory** is the one setting you must not skip.

1. Get a Gemini API key at <https://aistudio.google.com/apikey>, and set a spending or quota limit on it: the site has no login, so anyone who finds the address can use the scanner.
2. In Netlify: **Add new project > Import an existing project**, and pick this repository and the branch to deploy.
3. Set **Base directory** to `hot-wheels-garage`. The build command (`npm run build`), publish directory (`dist`) and functions directory come from `netlify.toml`.
4. Under **Environment variables** add:
   - `GEMINI_API_KEY`: your key. Tick **Contains secret values**.
   - `GEMINI_MODEL` (optional): defaults to `gemini-helium`, falling back to `gemini-3.5-flash-lite`.
5. Deploy. After changing a variable later, trigger a new deploy, because values are fixed per deploy.

Without a key everything except AI identification still works, using "Type it in myself".

> **Before you switch the scanner on:** Google's Gemini API terms have required users to be 18+ and have not allowed the API in apps directed at under-18s. On the free tier, submitted photos may also be used to improve Google's products. Check the [current terms](https://ai.google.dev/gemini-api/terms).

## Put it on the phone

Install it **first**, then add cars: on iPhone the installed app and Safari keep separate storage.

- iPhone: open the site in Safari, Share, **Add to Home Screen**.
- Android: open it in Chrome, menu, **Add to Home screen** / **Install app**.

On iPhone the ring/silent switch can mute the engine sounds.

## Backups

Settings > **Export Backup** saves a `.json` file with every car and photo (videos are optional). **Import Backup** merges it into the garage on any phone. There is no copy anywhere else, so export now and then.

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
| `netlify/functions/identify-car.mjs` | Calls Gemini; the only place the key is used |
| `shared/car-schema.mjs` | Cleans car details from AI, forms and backups |
| `src/three/ShowroomEngine.ts` | The 3D showroom |
| `src/components/Showreel.tsx` | The 12-second showreel |
| `src/lib/db.ts` | IndexedDB storage |
