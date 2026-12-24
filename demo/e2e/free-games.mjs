// Free games come up about once in 139 spins, so an ordinary run rarely meets them. With FREE_GAMES=1 the player's spin is
// repeated on the real server until one triggers, and that result goes to the app. Nothing in it is made up.
export async function untilFreeGames(page) {
  if (process.env.FREE_GAMES !== "1") return;
  let done = false;
  await page.route("**/slots/spin", async (route) => {
    let reply = await route.fetch();
    let body = await reply.json();
    const { betLevel } = route.request().postDataJSON();
    const headers = { ...route.request().headers() };
    delete headers["content-length"];
    const post = async (path, data) => {
      for (;;) {
        const r = await page.request.post(new URL(path, route.request().url()).href, { headers, data });
        if (r.status() !== 429) return r;
        await new Promise((ok) => setTimeout(ok, 5000)); // the server's per-player limit
      }
    };
    while (!done && reply.ok() && !body.feature?.triggered) {
      const s = await (await post("/slots/start-session", {})).json();
      reply = await post("/slots/spin", { sessionId: s.sessionId, betLevel });
      body = await reply.json();
    }
    done = true;
    await route.fulfill({ status: reply.status(), json: body });
  });
}
