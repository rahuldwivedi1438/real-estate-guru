# Real eState Guru

Multi-tenant real estate CRM with two portals:

- **Super Admin portal** (`/sa/login`) for the Real eState Guru team. It manages customers (tenants), subscription plans, payments and invoices, support tickets, platform users and platform settings.
- **Company portal** (`/login`) for each tenant. It covers dashboards, projects, leads, clients and client finance, employees, attendance, leave, expenses, admin requests, support tickets, settings, subscription and profile. Access is role-based (Admin, Director, Manager, Team Leader, Sales Executive, Reception / HR, plus custom roles) and scoped to the reporting hierarchy.

It is built from the *Real eState Guru – App Design v2* canvas, the Product Requirements and the BRD.

## Requirements

- **Node.js 22.5 or newer** (it uses the built-in `node:sqlite`, so there is no database server to install)
- npm

## Run it locally

```bash
npm run install:all
```

```bash
npm run build
```

```bash
npm start
```

Open **http://localhost:4000**. On first start the database is created and filled with demo data.

### Development mode (hot reload)

```bash
npm run dev
```

This runs the API on http://localhost:4000 and the web app on **http://localhost:5173**, which proxies `/api` to the API.

### Reset demo data

```bash
npm run seed
```

## Troubleshooting

- **`npm error code EACCES` … "Your cache folder contains root-owned files"**: an earlier `sudo npm` left root-owned files in npm's cache. Run `sudo chown -R $(id -u):$(id -g) ~/.npm` once, then run `npm run install:all` again. Don't use `sudo` for the install itself.
- **`No such built-in module: node:sqlite`** or an engine warning: upgrade Node.js to 22.5 or newer (`node -v` to check).
- **Port 4000 already in use**: `PORT=4100 npm start`.

## Logging in

Login uses a mobile number (or email) and a 6-digit OTP. No SMS gateway is connected in local mode, so the OTP appears on the OTP screen ("Your OTP is …", with a **Use it** button) and in the server log. Both login pages also have a **Demo accounts** panel; tap one to fill in the number.

| Portal | Role | Name | Mobile |
|---|---|---|---|
| Company (Sunrise Realty) | Admin | Arjun Kapoor | 98200 11223 |
| Company | Director | Meera Kapoor | 98200 11224 |
| Company | Manager | Rahul Mehta | 98200 11225 |
| Company | Team Leader | Priya Sharma | 98200 11226 |
| Company | Sales Executive | Amit Verma | 98200 11227 |
| Company | Reception / HR | Pooja Nair | 98200 11228 |
| Super Admin | Super Admin | Vivek Malhotra | 98111 22334 |
| Super Admin | Support (tickets only) | Anjali Rao | 98111 22335 |
| Super Admin | CTO | Rakesh Iyer | 98111 22336 |
| Super Admin | Finance | Neha Bhatia | 98111 22337 |

Other demo tenants are useful for edge cases:
- **Lakeview Realty** is in its grace period. Admin and Director get read-only access and can renew.
- **Coastal Homes** is past its grace period. Only the renewal page works, and non-admins are blocked.
- **Skyward Infra** is suspended, so its users cannot log in.

Find their admin mobiles under Super Admin → Customers.

## What's simulated locally

| Integration | Local behaviour |
|---|---|
| SMS / email OTP | OTP shown on screen and in the server log (`NODE_ENV=production` hides it) |
| Razorpay checkout and autopay | Test-mode gateway inside the app (UPI / card / net banking / wallet), including a "simulate failure" option |
| Email / WhatsApp / push notifications | In-app notifications. Sharing opens the device's WhatsApp (`wa.me`), email (`mailto:`) or share sheet |
| Native Android / iOS apps | The web app is responsive. Below 860 px it switches to the mobile layout from the design (night header, bottom tab bar, add-lead button) |
| GST invoice PDF | Printable invoice page; use the browser's *Save as PDF* |

## Project layout

```
server/            Express API (ESM) + SQLite (node:sqlite)
  db.js            schema + query helpers
  seed.js          demo data
  lib/             auth (OTP, sessions, impersonation), rbac (permissions + data scope), common helpers, jobs (reminders)
  routes/          one file per module (superadmin, leads, projects, clients, dashboard, employees, …)
  data/            reg.sqlite + uploads/ (created at runtime)
client/            React + TypeScript + Vite
  src/components/  design-system components (ui.tsx, Icon.tsx, charts.tsx, Logo.tsx, Notifications.tsx)
  src/layouts/     portal shells (sidebar, top bar, mobile tab bar)
  src/pages/sa/    Super Admin portal pages
  src/pages/company/  Company portal pages
  src/styles/app.css  design tokens + component styles (6 customer themes)
```

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | API / web port |
| `JWT_SECRET` | dev value | Session token signing key. **Set this in production.** |
| `NODE_ENV` | — | `production` stops returning the OTP in API responses |
| `DATA_DIR` | `server/data` | Database and uploads location |
