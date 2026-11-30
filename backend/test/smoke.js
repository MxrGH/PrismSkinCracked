"use strict";
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const sharp = require("sharp");

async function freePort() {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
async function waitFor(url, child) {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error("Backend exited before startup");
    try { const r = await fetch(url); if (r.ok) return r; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("Backend did not start");
}

(async () => {
  const port = await freePort();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "prismskin-test-"));
  const origin = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ["src/server.js"], {
    cwd: path.resolve(__dirname, ".."),
    env: { ...process.env, PORT: String(port), PUBLIC_ORIGIN: origin, DATA_DIR: dir, NODE_ENV: "test" },
    stdio: "ignore"
  });
  try {
    const metadataResponse = await waitFor(origin, child);
    const metadata = await metadataResponse.json();
    assert.equal(metadata.meta.implementationName, "PrismSkinCracked-Yggdrasil");
    assert.ok(metadata.signaturePublickey.includes("BEGIN PUBLIC KEY"));

    const registration = await fetch(origin + "/api/register", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "SmokePlayer", password: "correct-horse-battery" })
    });
    assert.equal(registration.status, 201);
    const registered = await registration.json();

    const login = await fetch(origin + "/authserver/authenticate", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "SmokePlayer", password: "correct-horse-battery", clientToken: "test-client-token" })
    });
    assert.equal(login.status, 200);
    const session = await login.json();
    assert.ok(session.accessToken && session.refreshToken);

    const png = await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 20, g: 120, b: 220, alpha: 1 } } }).png().toBuffer();
    const form = new FormData();
    form.append("file", new Blob([png], { type: "image/png" }), "skin.png");
    form.append("model", "slim");
    const upload = await fetch(origin + "/api/user/skin", {
      method: "POST", headers: { authorization: "Bearer " + session.accessToken }, body: form
    });
    assert.equal(upload.status, 200);

    const cslProfileResponse = await fetch(origin + "/csl/SmokePlayer.json");
    assert.equal(cslProfileResponse.status, 200);
    const cslProfile = await cslProfileResponse.json();
    assert.equal(cslProfile.username, "SmokePlayer");
    assert.ok(cslProfile.textures.slim);
    const cslTextureResponse = await fetch(origin + "/csl/textures/" + encodeURIComponent(cslProfile.textures.slim));
    assert.equal(cslTextureResponse.status, 200);
    assert.equal(cslTextureResponse.headers.get("content-type").split(";")[0], "image/png");
    const extraListResponse = await fetch(origin + "/csl/ExtraList.json");
    assert.equal(extraListResponse.status, 200);
    const extraList = await extraListResponse.json();
    assert.equal(extraList.type, "CustomSkinAPI");
    assert.equal(extraList.root, origin + "/csl/");

    const profileResponse = await fetch(origin + "/sessionserver/session/minecraft/profile/" + registered.id + "?unsigned=false");
    assert.equal(profileResponse.status, 200);
    const profile = await profileResponse.json();
    const texture = profile.properties.find(p => p.name === "textures");
    assert.ok(texture && texture.signature);
    assert.equal(crypto.verify("RSA-SHA1", Buffer.from(texture.value), metadata.signaturePublickey, Buffer.from(texture.signature, "base64")), true);
    const texturePayload = JSON.parse(Buffer.from(texture.value, "base64").toString("utf8"));
    assert.equal(texturePayload.textures.SKIN.metadata.model, "slim");

    const join = await fetch(origin + "/sessionserver/session/minecraft/join", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ accessToken: session.accessToken, selectedProfile: session.selectedProfile, serverId: "smoke-server-id" })
    });
    assert.equal(join.status, 204);
    const hasJoined = await fetch(origin + "/sessionserver/session/minecraft/hasJoined?username=SmokePlayer&serverId=smoke-server-id");
    assert.equal(hasJoined.status, 200);
    const joinedProfile = await hasJoined.json();
    assert.ok(joinedProfile.properties.some(p => p.name === "textures" && p.signature));

    const refreshed = await fetch(origin + "/authserver/refresh", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: session.refreshToken, clientToken: "test-client-token" })
    });
    assert.equal(refreshed.status, 200);
    const rotated = await refreshed.json();
    assert.ok(rotated.accessToken && rotated.refreshToken);
    console.log("Backend smoke test passed");
  } finally {
    child.kill("SIGTERM");
    await fs.rm(dir, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
