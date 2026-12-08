# Highlist V2 — Cloud Synchronisation Setup Guide

This guide walks through setting up **Supabase PostgreSQL + Auth**, deploying **Highlist** on **Vercel**, migrating your existing MacBook IndexedDB records to the cloud, and installing the app on your Android phone.

---

## 1. Creating a Supabase Project

1. Sign in to [https://supabase.com/dashboard](https://supabase.com/dashboard).
2. Click **New project**.
3. Choose your organization, name the project `highlist`, and generate a strong database password (save it in your password manager).

## 2. Choosing a Database Region

- Select the region closest to you for lowest latency—for India/IST usage, choose **ap-south-1 (Mumbai)** (or Singapore `ap-southeast-1` if Mumbai is unavailable on your tier).

## 3. Running the SQL Migrations

Run both SQL migration files from this repository in order inside **Supabase Dashboard → SQL Editor**:

1. Open [001_initial_schema.sql](supabase/migrations/001_initial_schema.sql), paste its entire contents into a new SQL query, and click **Run**.
   - Creates `daily_snapshots`, `daily_stocks`, `stock_master`, `qualification_cycles`, `cycle_appearance_dates`, `audit_logs`, and `user_settings`.
   - Enforces unique constraints (`(user_id, trading_date)`, `(snapshot_id, symbol)`, `(user_id, symbol, cycle_number)`, etc.).
   - Enables **Row Level Security (RLS)** on every table with `auth.uid() = user_id` owner-only policies.
2. Open [002_atomic_rpcs.sql](supabase/migrations/002_atomic_rpcs.sql), paste its entire contents into a new SQL query, and click **Run**.
   - Creates `SECURITY INVOKER` transactional PostgreSQL RPCs for atomic daily imports, snapshot corrections, cycle archive/restore transitions, and initial IndexedDB migration.

*(Alternatively, if using the Supabase CLI locally: `supabase link` followed by `supabase db push`.)*

## 4. Configuring Authentication (Single-User Owner Access)

Highlist is a private personal application. Lock down registration so arbitrary users cannot create accounts:

1. In **Supabase Dashboard → Authentication → Users**, click **Add user → Create new user**:
   - Enter your email address and a strong password.
   - Check **Auto Confirm User**.
2. Go to **Authentication → Sign In / Providers → Email**:
   - Keep **Email** enabled.
   - Turn **OFF** **"Allow new users to sign up"** (or disable public signups) so nobody else can register via password or Magic Link.
   - *(Optional)* Set `NEXT_PUBLIC_OWNER_EMAIL=your-email@example.com` in your environment variables so the Highlist login UI also rejects any other email address client-side.

## 5. Setting the Allowed Redirect URLs

In **Supabase Dashboard → Authentication → URL Configuration**:

1. Set **Site URL** to your production Vercel URL, e.g.:
   `https://your-highlist-app.vercel.app`
2. Add the following **Redirect URLs** (for Magic Link sign-in across devices and local development):
   - `https://your-highlist-app.vercel.app/**`
   - `http://localhost:3000/**`

## 6. Configuring Environment Variables (Local & Vercel)

Find your project credentials in **Supabase Dashboard → Project Settings → API**:

- **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
- **Publishable Key** (`sb_publishable_...`) → `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

**Never** place a Supabase `service_role` or secret key into client-side environment variables or commit `.env.local`.

For local development, copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

In **Vercel Dashboard → Your Project → Settings → Environment Variables**, add:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `NEXT_PUBLIC_OWNER_EMAIL` *(optional, recommended)*

Apply them to **Production** and **Preview** environments.

## 7. Deploying Through GitHub to Vercel

1. Push your Highlist repository to GitHub (keep the repository private if preferred).
2. In **Vercel Dashboard**, click **Add New → Project** and import your GitHub repository.
3. Keep the Next.js framework preset defaults (`npm run build`).
4. Add the environment variables from Step 6 and click **Deploy**.
5. After deployment succeeds, verify your final `*.vercel.app` domain is listed in Supabase **Redirect URLs** (Step 5).

## 8. Testing Login

1. Open your deployed Vercel URL on your MacBook.
2. You should see the **Sign in to Highlist** gate (all application routes are protected when unauthenticated).
3. Sign in using your **Email & Password** (or request a **Magic Link**).
4. Confirm you can access **Overview**, **Daily Import**, **Tracking**, **Active Watchlist**, **Read Archive**, and **History / Settings**, and verify **Sign Out** returns to the login screen.

## 9. Migrating Existing Local IndexedDB Data (MacBook)

If you already used Highlist V1 on your MacBook before connecting Supabase:

1. Open the **exact same origin/browser profile** on your MacBook where your IndexedDB records live (or export a JSON backup from V1 first if changing domains from `localhost` to `vercel.app`!).
   > **Important origin note:** Browser IndexedDB is scoped per origin (`http://localhost:3000` vs `https://your-app.vercel.app`). If you used V1 on `localhost:3000` and are moving to a `vercel.app` URL:
   > - Either export a JSON backup from `localhost:3000/settings` and restore it in **History / Settings → Import JSON Backup** after signing in on `vercel.app`, **OR**
   > - Connect `localhost:3000` to Supabase via `.env.local` first, sign in, and use the automatic **Migrate existing data to Cloud** screen!
2. When Highlist detects existing IndexedDB records and an empty cloud database:
   - Inspect the local snapshot, stock, cycle, and archive counts plus the pre-migration validation check.
   - Click **Download JSON Backup First** to keep a safe local file copy.
   - Click **Migrate existing data to Cloud**.
   - Highlist uploads records in dependency order, verifies cloud counts against local counts, and marks migration complete only after verification passes.
3. If both local IndexedDB and Supabase already contain records, Highlist stops automatic migration and shows the **Reconcile Local & Cloud Databases** screen so you can explicitly choose **Merge Local-Only Dates into Cloud** or **Use Cloud Data**.

## 10. Installing Highlist on Your Android Phone

1. Open your deployed `https://your-highlist-app.vercel.app` URL in **Chrome on Android**.
2. Sign in with the same owner email/password (or Magic Link).
3. Tap Chrome's **⋮ menu → Add to Home screen / Install app**.
4. Launch **Highlist** from your home screen—it opens in standalone PWA mode and automatically syncs with your MacBook's data.

## 11. Troubleshooting Sync Issues

- **Sync Status shows `Offline` or `Pending (N)`**:
  - Changes made offline are safely stored in your device's IndexedDB `syncQueue` and replayed automatically once connectivity returns. You can also click the **Sync Now** refresh icon in the top bar or **Retry Sync** in the alert banner.
- **Sync Error: `DUPLICATE_TRADING_DATE`**:
  - Another device already imported a snapshot for that trading date. Click **Sync Now** to pull the latest cloud snapshot, and use **History / Settings → Correct** if you intentionally need to replace it.
- **Sync Error: `CONFLICT: Only ACTIVE cycles can be archived` or `already has an active cycle`**:
  - Another device already marked that stock Read or restored it. Click **Sync Now** to refresh your local cache with the authoritative cloud state.
- **MacBook and phone show different counts**:
  - Confirm both devices are signed in with the **same email** and **neither device is in Demo Mode** (Demo Mode is isolated in `highlist_demo_db` and never syncs to Supabase). Click **Sync Now** on either device.
- **Authentication / Magic Link fails**:
  - Verify your Vercel production URL is added to **Supabase → Authentication → URL Configuration → Redirect URLs**, and verify `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in Vercel match your Supabase project.
