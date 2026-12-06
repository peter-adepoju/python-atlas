# Setting up Python Atlas

The site works straight away on GitHub Pages with no sign-in: lessons, the Python console, X-ray, exercises, quizzes, review and the playground all run in the learner's browser, and progress is saved on their device. There is no server and no database. This guide switches on the optional parts: **sign-in with Google** (progress kept in each learner's own Google Drive, on every device) and the **AI tutor** (each learner's own free Gemini key). Both are free.

## 1. Publish the site (GitHub Pages)

1. In the repository on GitHub: **Settings → Pages**.
2. Source: **Deploy from a branch**, branch `main`, folder `/docs`.
3. The site appears at `https://peter-adepoju.github.io/python-atlas/`.

The workflow in `.github/workflows/build.yml` rebuilds `docs/` whenever anything in `course/` changes, after checking every exercise.

## 2. Sign-in with Google (progress in the learner's Drive)

Sign-in runs entirely in the browser with Google Identity Services (`course/static/js/google.js`), the same way as Cadence. Each device keeps its own file in a "Python Atlas/sync" folder in the learner's Drive and reads the other devices' files; the newest value of each key wins (`course/static/js/progress.js`). Note images go to "Python Atlas/images" (`note-images.js`). The `drive.file` permission means the site only ever sees files it made.

1. In [Google Cloud Console](https://console.cloud.google.com/): create a project, then **APIs & Services → Library**: switch on the **Google Drive API**.
2. **Google Auth Platform → Branding / Audience**: fill in the app name and support email. Under **Audience**, press **Publish app** so it is "In production" (while it says "Testing", only the test users listed there can sign in, and their sign-in stops working after 7 days). The scopes used (`openid`, `email`, `profile`, `drive.file`) are not sensitive, so Google doesn't need to review the app.
3. **Data Access**: add the scopes `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` and `.../auth/drive.file`.
4. **Clients → Create client**, type **Web application**. Under **Authorised JavaScript origins** add `https://peter-adepoju.github.io` (and `http://localhost:8000` for testing). No redirect URI is needed.
5. Copy the **client ID** into `course/static/config.js` as `googleClientId`. A client ID is public. The client secret is never used; don't put it anywhere.

Commit `config.js`; the workflow rebuilds the site. Google's sign-in lasts about an hour without a server, so the site asks again on the learner's next tap (a Google window flashes open and closes).

## 3. The AI tutor

The tutor calls Google Gemini straight from the browser with each learner's own key (`course/static/js/gemini.js`). A learner creates a free key at [Google AI Studio](https://aistudio.google.com/apikey) and pastes it in the tutor panel or in **Settings → AI tutor**; it is kept on that device only. Nothing needs setting up for the site. Set `tutorEnabled: false` in `config.js` to hide the tutor.

Things to know about free keys:

- Gemini Flash-Lite is tried first because its free allowance is largest; Flash is the second choice. The limits are Google's, per key.
- Google may use free-tier prompts to improve its products, and its free tier isn't offered in every country. The tutor only sends the learner's question, the lesson name and the code or error they chose to share.

## Earlier accounts (Supabase)

Until December 2026 accounts lived in Supabase. `legacy-account.js` brings a device that is still signed in that way across once (its progress and note images), using the public URL and publishable key left in `config.js`. When nobody needs that any more, remove those two values from `config.js` and `legacy-account.js`, and delete the Supabase project. `supabase/` keeps the old schema and tutor function for reference.

## 4. Running it on your own computer

```bash
pip install markdown pyyaml
python course/validate.py     # checks every solution and example
python course/build.py        # writes docs/
python -m http.server -d docs 8000
```

Then open http://localhost:8000.
