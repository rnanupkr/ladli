# Deployment guide - Ubuntu on AWS EC2, Nginx, Gunicorn, MongoDB Atlas

```
Internet --443--> Nginx (TLS, static React build, /api proxy, rate limits)
                    |-- /            -> /opt/laadli/frontend/dist
                    `-- /api/*       -> Gunicorn 127.0.0.1:8000  (laadli-api.service)
laadli-scheduler.service (separate process)  --->  MongoDB Atlas (TLS, allow-listed IP)
Uploads: /var/lib/laadli/uploads   (outside the web root; served only through authenticated API calls)
```

> **Status of this guide.** The configuration files were written and the application was started in production mode
> (Gunicorn, `APP_ENV=production`) on a development machine, but **it has not been deployed to a real EC2 instance by
> the author of this repository.** Treat the first deployment as a rehearsal: use a throw-away instance and domain first.

## 0. Cost and AWS Free Tier - read before you start
Prices and Free Tier terms change; check <https://aws.amazon.com/free/> and <https://www.mongodb.com/pricing> on the day.
* **EC2**: a `t3.small` or `t3.micro` is enough for ~15 employees. Free Tier eligibility depends on the *account's* programme
  (accounts created after mid-2025 use a credit-based model, older accounts had 12 months of 750 h `t2/t3.micro`). It is **not** guaranteed free - set an AWS Budget alert.
* **Also billed**: EBS volume, public IPv4 address (charged hourly), outbound data, Route 53 zone (if used), snapshots.
* **MongoDB Atlas**: the shared **M0** tier is free but limited (512 MB, no dedicated backups, throttled). For real money-handling data prefer **M10 or higher** (or at least M2/M5) with continuous backups.
* **SMS OTP** (Twilio or similar) is a paid per-message service. Customers can always order as guests, so OTP is optional (`OTP_PROVIDER=none`).
* TLS certificates from Let's Encrypt are free.

## 1. MongoDB Atlas
1. Create a project and a cluster (region near Mumbai, `ap-south-1`).
2. *Database Access*: create a user with **readWrite on one database only**; use a long random password.
3. *Network Access*: add the EC2 instance's **Elastic IP** only (never `0.0.0.0/0`).
4. Copy the `mongodb+srv://...` connection string - it goes in the server's env file, nowhere else.
5. Enable backups (M10+: continuous / snapshots).

## 2. EC2 instance
1. Ubuntu Server 22.04 or 24.04 LTS, 2 GB RAM recommended, 20 GB gp3.
2. Security group: inbound 22 (**your IP only**), 80 and 443 (anywhere). Nothing else. Allocate and attach an **Elastic IP**.
3. DNS: an `A` record for your domain (`laadli.example.com`) pointing to the Elastic IP.

## 3. Prepare the server
```bash
ssh ubuntu@<elastic-ip>
sudo apt-get update && sudo apt-get install -y git
sudo git clone <your-repo-url> /opt/laadli        # or copy the project there
sudo bash /opt/laadli/deployment/scripts/bootstrap-server.sh
sudo chown -R laadli:laadli /opt/laadli
```
`bootstrap-server.sh` installs Nginx, Python, Node 20, certbot, creates the `laadli` service account, `/var/lib/laadli/uploads`,
`/etc/laadli` and enables the firewall (SSH + web).

## 4. Configuration (secrets live only here)
```bash
sudo cp /opt/laadli/.env.example /etc/laadli/laadli.env
sudo chown root:laadli /etc/laadli/laadli.env && sudo chmod 640 /etc/laadli/laadli.env
sudo nano /etc/laadli/laadli.env
```
Set at least:
```ini
APP_ENV=production
SECRET_KEY=<python3 -c "import secrets;print(secrets.token_urlsafe(48))">
JWT_SECRET_KEY=<another random value>
MONGO_URI="mongodb+srv://USER:PASSWORD@cluster.xxxxx.mongodb.net/?retryWrites=true&w=majority"
MONGO_DB_NAME=laadli_enterprises
PUBLIC_BASE_URL=https://laadli.example.com
CORS_ORIGINS=https://laadli.example.com
COOKIE_SECURE=true
TRUSTED_PROXY_COUNT=1
OTP_PROVIDER=none            # or twilio + TWILIO_* values
UPLOAD_DIR=/var/lib/laadli/uploads
```
The application **refuses to start** in production with default secrets, `OTP_PROVIDER=dev`, an insecure cookie setting or a mock database.

## 5. First deployment
```bash
bash /opt/laadli/deployment/scripts/deploy.sh      # installs deps, runs tests, creates indexes, builds the UI, starts services
bash /opt/laadli/deployment/scripts/create-admin.sh  # prompts for the first administrator's name, mobile and password
```
`deploy.sh` is repeatable: it pulls the branch, installs dependencies, runs the backend and frontend tests (against an in-memory
database, never your Atlas data), applies indexes (`scripts/init_db.py`), builds the frontend, installs/restarts both systemd units and waits for `/api/health`.
Set `SKIP_TESTS=1` only in an emergency.

## 6. Nginx and HTTPS
```bash
# a) temporary HTTP site so Let's Encrypt can validate the domain
sudo cp /opt/laadli/deployment/nginx/laadli-bootstrap-http.conf /etc/nginx/sites-available/laadli
sudo sed -i 's/laadli.example.com/YOUR.DOMAIN/g' /etc/nginx/sites-available/laadli
sudo ln -sf /etc/nginx/sites-available/laadli /etc/nginx/sites-enabled/laadli && sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/certbot -d YOUR.DOMAIN --agree-tos -m you@example.com
# b) the real site
sudo cp /opt/laadli/deployment/nginx/laadli.conf /etc/nginx/sites-available/laadli
sudo sed -i 's/laadli.example.com/YOUR.DOMAIN/g' /etc/nginx/sites-available/laadli
sudo nginx -t && sudo systemctl reload nginx
```
Certbot installs a timer that renews automatically; check with `sudo certbot renew --dry-run`.

## 7. Verify
```bash
curl -s https://YOUR.DOMAIN/api/health          # {"data":{"status":"ok"},"success":true}
systemctl status laadli-api laadli-scheduler
journalctl -u laadli-api -f
```
Then sign in at `https://YOUR.DOMAIN/staff`, open *Settings* and fill in business name, **UPI ID**, WhatsApp number; add products' prices and employees; place a test order from your phone.

## 8. Operations
| Task | Command |
|---|---|
| Deploy an update | `bash /opt/laadli/deployment/scripts/deploy.sh` |
| Logs | `journalctl -u laadli-api -n 200`, `journalctl -u laadli-scheduler -n 200`, `/var/log/nginx/` |
| Restart | `sudo systemctl restart laadli-api laadli-scheduler` |
| Run the scheduler once | `sudo -u laadli bash -c 'set -a; . /etc/laadli/laadli.env; set +a; cd /opt/laadli/backend && .venv/bin/python -m app.scheduler.runner --once'` |
| Add an administrator | `bash /opt/laadli/deployment/scripts/create-admin.sh` |
| Re-apply indexes | `bash /opt/laadli/deployment/scripts/init-db.sh` |

## 9. Backups and restore
* **Database**: Atlas backups (M10+) and/or `deployment/scripts/backup.sh` (mongodump, needs the *MongoDB Database Tools* package). Install the *MongoDB Database Tools* first. Example cron entry (`sudo -u laadli crontab -e`; `/var/backups/laadli` is created by the bootstrap script):
  `15 2 * * * /opt/laadli/deployment/scripts/backup.sh >> /var/lib/laadli/backup.log 2>&1`
* **Uploads** (payment screenshots, product images) are included by `backup.sh` as a tarball. **Copy `/var/backups/laadli` off the server** (e.g. to S3 with lifecycle rules) - same-disk backups do not survive a lost instance.
* **Restore**: `deployment/scripts/restore.sh <archive>` (asks you to type the database name; destructive). **Test a restore at least once** into a scratch database before you depend on it.

## 10. Security checklist
- [ ] SSH key-only login, port 22 restricted to your IP; unattended-upgrades enabled
- [ ] `/etc/laadli/laadli.env` is `640 root:laadli`, not in git; secrets are long random values
- [ ] Atlas IP allow-list = the Elastic IP only; DB user limited to one database
- [ ] `COOKIE_SECURE=true`, `TRUSTED_PROXY_COUNT=1`, HTTPS only, HSTS active
- [ ] Default administrator does not exist - you created one with your own password
- [ ] `OTP_PROVIDER` is not `dev`
- [ ] AWS Budget alert set; EBS snapshots / backups verified by a test restore
- [ ] Rate limits use in-memory storage - fine for **one** Gunicorn host; set `RATELIMIT_STORAGE_URI` to Redis if you ever run several hosts

## 11. Scaling notes
One `t3.small` with 3 Gunicorn workers comfortably serves this business. If you add servers: put Redis behind `RATELIMIT_STORAGE_URI`,
keep **exactly one** scheduler (the DB lease already protects against accidental duplicates) and move uploads to shared storage (S3) - the upload code is isolated in `app/services/catalog.py`.
