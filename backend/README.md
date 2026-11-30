# PrismSkinCracked Yggdrasil backend

Self-hosted custom-account authentication and skin service. It does **not** authenticate Microsoft/Mojang accounts. Players must use accounts registered on this service, and multiplayer servers must be configured to trust this Yggdrasil provider.

## Requirements

- Node.js 20+
- HTTPS reverse proxy in production
- Persistent writable `DATA_DIR` (contains the SQLite database, RSA signing keys and uploaded skins)

## Run

```sh
cd backend
cp .env.example .env
# Edit PUBLIC_ORIGIN to your public HTTPS origin
npm install
npm start
```

The service creates its RSA-3072 signing keypair on first start. Back up `data/signing-private.pem` securely. **Do not regenerate or publish the private key** after users have uploaded skins; doing so invalidates signed texture properties. Keep `data/` out of source control.

Create an account:

```sh
curl -X POST https://skins.example.com/api/register \
  -H 'Content-Type: application/json' \
  -d '{"username":"ExamplePlayer","password":"use-a-long-unique-password"}'
```

## Endpoints

- `GET /`: authlib-injector metadata, including `meta.signaturePublickey` and `meta.skinDomains`.
- `POST /api/register`: create a custom account (password minimum 10 characters).
- `POST /authserver/authenticate`: Yggdrasil username/password login.
- `POST /authserver/refresh`: rotate access credentials.
- `POST /authserver/validate` and `/authserver/invalidate`.
- `POST /sessionserver/session/minecraft/join`: record authenticated server join.
- `GET /sessionserver/session/minecraft/hasJoined`: verify a recent join.
- `GET /sessionserver/session/minecraft/profile/:uuid?unsigned=false`: signed texture property.
- `POST /api/user/skin`: authenticated multipart upload, field `file`, field `model` = `classic` or `slim`.
- `GET /api/user/profile`: authenticated current profile and skin URL.
- `GET /api/skins/:username`: public, read-only skin lookup for compatible PrismSkinCracked clients; returns only the username, model and skin URL.

The accepted skin dimensions are 64x64 and legacy 64x32 PNG. Uploads are size-limited and re-encoded by Sharp before being served.

## Important compatibility notes

This is a minimal private Yggdrasil service, not a public Mojang API replacement. Configure the Minecraft server and client with the same authlib-injector metadata URL. The server must use the matching authentication provider for `hasJoined` verification. The service uses RSA-SHA1 signatures for compatibility with the Yggdrasil texture-property signature convention; keep the private key protected and serve all traffic over HTTPS.

The launcher integration still needs to be wired into this fork's existing account task, account serialization, UI and launch-argument pipeline. Do not add a new account enum value without updating all account-type switches and account UI flows.
