# Ph.D. Research Portal: Vercel + Postgres version

Static page in `public/`, one serverless API in `api/[...path].js`, data in a hosted Postgres database (Neon or Supabase, both have free tiers).

## Deploy, step by step
1. **Database.** Create a free project at neon.tech (or supabase.com). Copy the Postgres connection string (starts with `postgres://`). The tables are created automatically on the first request.
2. **GitHub.** Create a new repository and upload everything in this folder (keep the `api` and `public` folders as they are).
3. **Vercel.** On vercel.com sign in with GitHub, choose Add New, then Project, import the repository. Leave Framework as "Other" and press Deploy.
4. **Settings, then Environment Variables.** Add `DATABASE_URL` (the string from step 1). Optionally add `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SUPERVISOR_EMAIL`, `SUPERVISOR_PASSWORD` (only used the first time). Then go to Deployments and press Redeploy.
5. **Domain.** Settings, then Domains, add the client's domain and add the DNS record Vercel shows at the domain provider. HTTPS is automatic.
6. **Check.** Log in as admin (see below), change the default passwords under "Change password", register a scholar from a second device, and confirm the admin sees that scholar.

## First logins (if you set no variables)
- Admin: admin@portal.com / Admin@123
- Supervisor: supervisor@portal.com / Supervisor@123
Change both right after the first login.

## Notes
- Passwords are hashed on the server (scrypt). Sessions use HttpOnly, SameSite=Strict, Secure cookies. Login attempts are limited to 10 per 15 minutes.
- Import (admin): CSV or Excel with Scholar_Name, Email, Department, Registration_Date (YYYY-MM-DD), Research_Progress_Percent; optional Research_Title, Expected_Viva_Date. A preview comes first. New scholars get a one-time temporary password, shown once.
- Not included yet: email deadline reminders, password reset by email, assigning scholars to a specific supervisor.
