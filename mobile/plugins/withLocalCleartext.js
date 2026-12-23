// The demo API is plain HTTP on this machine or the local network, and release builds must reach it.
// Android's network security config cannot express private IP ranges, so cleartext is permitted
// app-wide. The restriction lives in the JS layer, which only accepts loopback and private LAN
// hosts (src/config/apiBase.ts). iOS uses NSAllowsLocalNetworking instead (app.config.js).
const { withAndroidManifest, withDangerousMod } = require("expo/config-plugins");
const path = require("path");
const fs = require("fs");

const NETWORK_SECURITY_CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <!-- Demo only: see plugins/withLocalCleartext.js -->
  <base-config cleartextTrafficPermitted="true" />
</network-security-config>
`;

module.exports = function withLocalCleartext(config) {
  config = withDangerousMod(config, [
    "android",
    async (modConfig) => {
      const dir = path.join(modConfig.modRequest.platformProjectRoot, "app", "src", "main", "res", "xml");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "network_security_config.xml"), NETWORK_SECURITY_CONFIG);
      return modConfig;
    },
  ]);
  return withAndroidManifest(config, (modConfig) => {
    const app = modConfig.modResults.manifest.application?.[0];
    if (app) app.$["android:networkSecurityConfig"] = "@xml/network_security_config";
    return modConfig;
  });
};
