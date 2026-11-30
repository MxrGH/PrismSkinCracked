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
- `GET /csl/:username.json`: CustomSkinLoader CustomSkinAPI profile response.
- `GET /csl/textures/:resource`: public skin texture resource used by CustomSkinLoader.
- `GET /csl/ExtraList.json`: downloadable CustomSkinLoader ExtraList entry for this service.

The accepted skin dimensions are 64x64 and legacy 64x32 PNG. Uploads are size-limited and re-encoded by Sharp before being served.

## CustomSkinLoader compatibility

The backend exposes the CustomSkinLoader **CustomSkinAPI** protocol at `https://YOUR-SKIN-DOMAIN/csl/`. This allows supported client-side CustomSkinLoader builds to retrieve uploaded PrismSkinCracked skins. The Minecraft server itself does not need a plugin or mod.

To enable it for a player:

1. Install CustomSkinLoader in the Minecraft instance using the loader and game version that instance already uses (Fabric, Forge, NeoForge or Quilt where supported).
2. Start the game once so CustomSkinLoader creates its configuration folders, then close the game.
3. Download `https://YOUR-SKIN-DOMAIN/csl/ExtraList.json`.
4. Put the downloaded JSON file in `.minecraft/CustomSkinLoader/ExtraList/` (or that instance's equivalent game directory).
5. Start the game. Other players also need CustomSkinLoader configured with the same skin service to see these custom skins.

You can also add this entry manually to the `loadlist` in `CustomSkinLoader.json`:

```json
{
  "name": "PrismSkinCracked",
  "type": "CustomSkinAPI",
  "root": "https://YOUR-SKIN-DOMAIN/csl/"
}
```

Replace `YOUR-SKIN-DOMAIN` with the backend's actual public HTTPS host. CustomSkinLoader is a client mod, so the setup is performed by each player. Launchers such as PrismSkinCracked, MultiMC, ATLauncher, SKlauncher and the official launcher can use this route only when the selected game instance has a supported mod loader and CustomSkinLoader installed. This is not native integration into those launchers, and unmodified vanilla clients will not fetch these skins. TLauncher may have its own skin hooks, so compatibility alongside its built-in skin system is not guaranteed.

The API currently returns the selected skin model (classic/default or slim) and serves the uploaded PNG as a separate texture resource. This integration does not make custom PrismSkinCracked account authentication interchangeable with Microsoft/Mojang authentication.

## TLauncher setup

TLauncher can use the PrismSkinCracked skin service through the client-side CustomSkinLoader mod. This is separate from TLauncher's own account-based skin/cape system: the built-in TLauncher skin switch does not let a third-party skin server replace its provider.

1. In TLauncher, install/select a Forge or Fabric profile for a Minecraft version supported by the CustomSkinLoader release you choose. TLauncher documents installing mods by selecting the matching loader version, launching it once, and placing the mod JAR in the active game's `mods` folder.
2. Download the official CustomSkinLoader build that matches that exact Minecraft version and loader. Do not use a Forge JAR in a Fabric profile or vice versa.
3. In TLauncher, click **Open folder** (the folder icon) for the game directory you are actually launching. Open or create its `mods` folder and put the CustomSkinLoader JAR there.
4. Launch that modded profile once, then close Minecraft.
5. Download `https://YOUR-SKIN-DOMAIN/csl/ExtraList.json` and put the JSON file in `CustomSkinLoader/ExtraList/` inside that same game directory. The file can be named `PrismSkinCracked.json`.
6. Launch the same profile again. Players who should see PrismSkinCracked skins must also install CustomSkinLoader and add the same ExtraList file.

**Username requirement:** the in-game player name must match the PrismSkinCracked account username that owns the uploaded skin. The current skin lookup is username-based; it does not automatically map a TLauncher/Microsoft account to a different PrismSkinCracked account.

**No server plugin:** this setup is client-side. The Minecraft server does not need a PrismSkinCracked plugin. Every viewer needs the compatible client mod to retrieve these skins.

**Built-in TLauncher skins:** TLauncher's own skin system uses TLauncher accounts and its own skin service. PrismSkinCracked does not replace or modify that proprietary provider. If TLauncher's own skin hook conflicts with CustomSkinLoader in a particular profile, use the CustomSkinLoader profile without enabling TLauncher's custom-version skin hook. This combination has not yet been live-tested against every TLauncher build.

## Important compatibility notes

This is a minimal private Yggdrasil service, not a public Mojang API replacement. Configure the Minecraft server and client with the same authlib-injector metadata URL. The server must use the matching authentication provider for `hasJoined` verification. The service uses RSA-SHA1 signatures for compatibility with the Yggdrasil texture-property signature convention; keep the private key protected and serve all traffic over HTTPS.

The launcher integration still needs to be wired into this fork's existing account task, account serialization, UI and launch-argument pipeline. Do not add a new account enum value without updating all account-type switches and account UI flows.
