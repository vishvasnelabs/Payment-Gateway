# The first owner, and how an owner signs in

There is no public sign-up. A person becomes an owner in one of three ways, and all three end at the same
place: the console login page.

## 1. A fresh deployment — one bootstrap command

A new database has no `console_user` rows, so nobody can sign in, and only an owner can invite an owner.
The way out is a single command on the server, where the operator already has the database credentials:

```bash
cd services/payments
DATABASE_URL='postgresql://…' \
BOOTSTRAP_EMAIL='owner@merchant.example' \
BOOTSTRAP_PASSWORD='at least ten characters' \
BOOTSTRAP_MERCHANT_NAME='Acme Retail' \
npm run bootstrap:owner
```

What it does:

- applies any pending migrations, then creates the merchant if the database has none (or uses the oldest
  active one, or `BOOTSTRAP_MERCHANT_ID` if given);
- creates that person as an **active owner** with a scrypt `password_hash`, so they can sign in immediately;
- writes `user.invited` to the audit trail with `actor: bootstrap`, so the trail shows where this owner came from;
- refuses to run a second time — once an owner with a password exists, people are added from **Team → Invite**.

The password is never echoed, never stored in plaintext, and is subject to the same rules as any other
password: at least 10 characters and not containing the email's local part.

## 2. An existing owner creates a merchant and its first owner

Settings → Merchants → **Add a merchant**: business name, owner's email, owner's name, owner's first
password. The same thing over the admin API:

```http
POST /v1/admin/merchants          (X-Api-Key: the operator key)
{ "name": "Acme Retail", "ownerEmail": "owner@acme.example", "ownerPassword": "…" }
```

`ownerEmail` without `ownerPassword` is refused (`422 password_required`) — an owner who cannot sign in is a
dead end. The first owner is created in the same insert as the merchant's member row.

## 3. An owner invites another owner

Team → Invite member → role **Owner** → initial password. Only an owner may add an owner or an admin
(`403 forbidden_role` otherwise). The inviter sees the email + password once to hand over.

## Signing in

1. Open the console's `/login` page.
2. Email + password.
3. The platform verifies the scrypt hash (dummy work for unknown emails, throttled after five failures),
   returns the role and its action list, and the console stores the 12-hour session in an **HttpOnly** cookie.
4. First successful sign-in flips `invited` → `active`; the person changes the handover password at
   **Settings → Access & security → Your password**.

Live deployments never show demo credentials: the sandbox role cards and the shared sandbox password exist
only when the console runs in demo mode.
