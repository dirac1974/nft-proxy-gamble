const { withMainApplication } = require("expo/config-plugins");

// Dark mode before the first window exists. expo-system-ui sets it as the main activity is created, by which time
// React Native has already chosen light colours for that window's navigation bar.
const LINE = "androidx.appcompat.app.AppCompatDelegate.setDefaultNightMode(androidx.appcompat.app.AppCompatDelegate.MODE_NIGHT_YES)";

module.exports = (config) =>
  withMainApplication(config, (c) => {
    const { contents } = c.modResults;
    if (contents.includes(LINE)) return c;
    const out = contents.replace("super.onCreate()", `super.onCreate()\n    ${LINE}`);
    if (out === contents) throw new Error("withDarkFromStart: super.onCreate() not found in MainApplication");
    c.modResults.contents = out;
    return c;
  });
