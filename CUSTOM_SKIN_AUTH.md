# Custom Skin Accounts

This branch adds a private Yggdrasil account type to PrismSkinCracked.

## Backend

See [backend/README.md](backend/README.md). Run the service on HTTPS and register users through `POST /api/register`. The launcher does not use Microsoft credentials for this provider.

## Launcher setup

1. Build PrismSkinCracked with the existing Qt 6 toolchain and dependencies.
2. Install a trusted, official authlib-injector release from its upstream project. Verify its release signature/checksum using the upstream release information.
3. Place the JAR at the platform's `QStandardPaths::AppLocalDataLocation/authlib-injector.jar`. The launcher deliberately does not download executable JARs from an arbitrary skin server.
4. Open **Settings → Accounts → Add Custom Skin Account…** and enter the HTTPS Yggdrasil metadata URL, username and password.
5. Select the custom account and use **Manage Custom Skin…** to choose a 64×64 or legacy 64×32 PNG and upload it as Classic or Slim.
6. Launch the game. The launcher adds `-javaagent:<local-jar>=<provider-url>` only for the custom account.

## Server requirement

The multiplayer server must be configured to use the same authlib-injector provider URL. A custom account will not authenticate to ordinary Mojang-authenticated servers. Do not use this system to collect Microsoft passwords or impersonate Microsoft authentication.

## Security

- Keep the backend signing private key and SQLite database out of Git.
- Use HTTPS and persistent storage.
- Back up the signing key; replacing it invalidates texture signatures.
- The launcher stores access/refresh tokens in the normal account file. It never serializes the custom account password.
- The launcher expects the authlib-injector JAR to be installed locally and does not silently execute an unverified download.
