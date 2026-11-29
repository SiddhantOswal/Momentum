# Landing and sign-in pages

Source for the public landing page (`/`) and the sign-in page (`/login`). Each builds to one
self-contained file in `public/site/`, which the Hono server in `index.mjs` serves.

    cd site
    npm ci
    npm run build      # writes ../public/site/index.html and login.html

`npm run build:site` at the repo root does the same. Commit the rebuilt files in `public/site/` with
the source change: the Docker image copies `public/` and does not build this folder. A test
(`test/site-build.test.js`) fails when `site/` changed and `public/site/` was not rebuilt.

## Where links go

`src/links.js` holds every outbound link. `app` is `/login` and `dashboard` is `/app/`. The demo
video, blog and the founders' LinkedIn and X addresses are empty until they are supplied; empty
values render as plain text.

## Sign-in

The page reads Firebase settings from `/api/auth/config` and exchanges a verified Google ID token
for a session at `/api/auth/session`. Verified Google accounts at gmail.com and google.com use the
same button for their first visit and returning sign-in. Only Firebase session cookies open the
dashboard when `USTAAD_AUTH_MODE=FIREBASE_SESSION`.

## Model file

`src/model/m01.glb` is the 3D model on the landing page. It was made by the Momentum founders, who own it.
