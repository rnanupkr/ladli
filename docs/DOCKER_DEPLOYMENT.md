# Docker deployment (portable - EC2 or anywhere)

Everything runs from `docker-compose.yml`:

| Container | What | Port |
|---|---|---|
| `web` | Nginx serving the React build and proxying `/api` | **host 5173 -> 80** (the only published port) |
| `api` | Flask + Gunicorn | 8000, internal only |
| `scheduler` | subscription delivery generator (its own container) | none |
| `init` | one-shot: checks the DB connection, creates indexes/default settings | none |
| `mongo` | *optional* self-hosted MongoDB (`--profile localdb`) | none |

Uploaded files (payment screenshots, product images) live in the `uploads` Docker volume. The database is MongoDB Atlas by default,
so the server itself holds no business data except uploads. All containers use `restart: unless-stopped`, Docker is enabled at boot, and
`laadli.service` (systemd) re-creates the stack at boot.

## Ports to open (AWS security group)
* **5173/tcp** from anywhere - the website. That is all users need.
* **22/tcp** from *your IP only* - SSH.
* Nothing else: the API (8000) and MongoDB are not published. MongoDB Atlas is reached **outbound** (443/27017), which is open by default.
* In **Atlas -> Network Access**, add the server's public IP (use an Elastic IP so it never changes).
* For HTTPS later you also open 443 (and 80 for certificate issuing) - see "HTTPS" below.

## First deployment
```bash
git clone https://github.com/rnanupkr/ladli.git ~/ladli      # any machine with SSH access
ssh -t <server> 'cd ~/ladli && ./deployment/docker/first-run.sh'
```
`first-run.sh` installs Docker (+ Compose, Buildx, 2 GB swap on small servers), writes `.env` with freshly generated secrets, asks for the
MongoDB host / user / **password (hidden, stored only in `.env` on the server, mode 600)**, builds and starts the containers, helps you create the first
administrator, and enables the boot service. Re-running it is safe.

Then open `http://<server-ip>:5173`, sign in at `/staff`, and in **Admin -> Settings** enter the UPI ID and WhatsApp number; in **Products** set the three
qualities and prices (production starts empty - there is no demo data).

## Operations
```bash
cd ~/ladli
docker compose ps                         # status / health
docker compose logs -f api scheduler web  # logs
./deployment/docker/update.sh             # git pull + rebuild + restart (data untouched)
./deployment/docker/create-admin.sh       # another administrator (run with ssh -t)
sudo systemctl status laadli              # boot service
docker compose restart api                # restart one service
```
## Backups and going back to an earlier version
```bash
./deployment/docker/backup.sh before-change   # restore point: code version, images, .env, database export, uploads
./deployment/docker/rollback.sh               # list restore points (server folders + GitHub tags backup-* / stage-*)
./deployment/docker/rollback.sh before-change # switch the app back (no rebuild needed - saved images are reused)
./deployment/docker/rollback.sh latest        # return to the newest version from GitHub
```
Restore points live in `~/laadli-backups/<name>/` (mode 700). Rollback switches only the app; the database is never touched.
To bring old data back, import the files from `database.tar.gz` (one JSON file per collection) with MongoDB Compass.
Make a restore point before every update you are unsure about.

## Moving to another server / cloud
1. New machine with SSH access -> `git clone` -> `./deployment/docker/first-run.sh` (point it at the same Atlas cluster; allow the new IP in Atlas).
2. Copy the uploads volume (command above, then untar into the new `laadli_uploads` volume) if you have customer screenshots to keep.
3. Switch the DNS / IP. No EC2-specific configuration exists anywhere in the images.
Without Atlas: `MONGO_URI=mongodb://mongo:27017` and `docker compose --profile localdb up -d` (then back up the `mongo-data` volume with `mongodump`).

## HTTP vs HTTPS - important
With only an IP address there is no TLS certificate, so the site runs over **plain HTTP**: passwords and session tokens are not encrypted in transit.
This is enabled by `ALLOW_INSECURE_HTTP=true` / `COOKIE_SECURE=false` in `.env` (the app refuses to start in production without that explicit opt-in).
Use it for testing. For real customers get a domain and HTTPS: point a DNS name at the server, put Caddy / Nginx+certbot / an AWS load balancer with an ACM certificate
in front of port 5173, then set `COOKIE_SECURE=true`, remove `ALLOW_INSECURE_HTTP`, and change `PUBLIC_BASE_URL` / `CORS_ORIGINS` to the `https://` address.

## Troubleshooting
| Symptom | Fix |
|---|---|
| `init` fails: "Cannot connect to MongoDB" | wrong user/password, or the server IP is not in Atlas Network Access |
| `init` says the DB name differs in letter case | database names are case-sensitive: set `MONGO_DB_NAME` exactly as shown |
| Site loads but login immediately logs out | `COOKIE_SECURE=true` while using `http://`, or `PUBLIC_BASE_URL`/`CORS_ORIGINS` don't match the address you browse |
| `docker: permission denied` | log out and in again after the first install (docker group), or prefix with `sudo` |
| Build killed / out of memory | the install script adds swap; check `free -m` |
| Public IP changed after a stop/start | allocate an Elastic IP; update `.env` (`PUBLIC_BASE_URL`, `CORS_ORIGINS`) and the Atlas allow-list |
