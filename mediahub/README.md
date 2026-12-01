# MEDIAHUB

A simple movie web app for a Jellyfin server. The server address is built in, so people only sign in with a username and password, or create their own account.

## Put it on GitHub and build it

1. Create a new empty repository on GitHub.
2. Upload everything in this folder, or from a terminal:
   ```
   git init
   git add .
   git commit -m "MEDIAHUB"
   git branch -M main
   git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPO.git
   git push -u origin main
   ```
3. Open the **Actions** tab. The "Build MEDIAHUB image" workflow runs on every push to `main` and publishes the image to `ghcr.io/YOUR-USERNAME/YOUR-REPO:latest` for both x86 and ARM.
4. If your server can't log in to GitHub, make the package public: your profile → Packages → the package → Package settings → Change visibility.

## Run it on your server

1. In Jellyfin go to Dashboard → API Keys and create a key named MEDIAHUB.
2. On the server, copy `docker-compose.yml` and `.env.example`. Rename `.env.example` to `.env` and fill in `JF_API_KEY`.
3. In `docker-compose.yml`, replace `OWNER/REPO` with your GitHub username and repo name in lowercase.
4. Start it:
   ```
   docker compose up -d
   ```
5. Open `http://SERVER-IP:8080`.

## Let people watch without installing anything

Viewers install nothing: they just open a link and sign in. Your server already runs Tailscale, so it uses Tailscale Funnel to give MEDIAHUB a public `https://` address. Only MEDIAHUB is shared. Your Jellyfin stays private.

1. In the Tailscale admin console, turn on HTTPS certificates and allow Funnel for your server.
2. On the server run `tailscale funnel --bg 8080`.
3. Share the `https://your-machine.your-tailnet.ts.net` address it prints.

If `JF_URL` is a Tailscale address (`100.x.x.x`) and the container can't reach it, use the server's local network address instead.

## Good to know

- To change the Jellyfin address, set `JF_URL` in `.env`.
- Only the parts of Jellyfin that the app needs are passed through. Sign-in is limited to 10 attempts per 10 minutes per device, and sign-up to 5 per hour.
- Viewers' browsers load the video player library (hls.js) from cdnjs, so their devices need internet access.
- New accounts are watch-only. Set `INVITE_CODE` if you don't want just anyone to sign up. Leave `JF_API_KEY` empty to turn sign-up off.
- Opening `public/index.html` directly from a file won't work, because it relies on the container to reach Jellyfin.
