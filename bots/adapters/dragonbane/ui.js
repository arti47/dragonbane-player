/* Dragonbane UI checks (npx play-bots ui): the screens to keep pictures of, and how to open each
   one through the screen. Set-up: the pre-made mage Aodhan (so the sheet has spells). Every screen
   opens on a fresh page with that hero already made; pictures are compared with bots/approved/ui/. */
const to = async (u, r) => { await u.closeDialogs(); await u.eval((x) => document.dispatchEvent(new CustomEvent("db:go", { detail: x })), r); await u.wait(300); };
const sheet = async (u, tab) => {
  await to(u, "home"); await u.tap("hero-card"); await u.waitFor("hero-stats", null, 3000);
  if (tab) { await u.tap("sheet-tab", { where: { tab } }); await u.wait(250); }
};
const story = async (u) => { await to(u, "adventure"); };
const scene = async (u) => { await story(u); await u.tap("act-scene"); await u.type("scene-place", "The Old Mill"); await u.type("scene-hook", "Find the missing scout"); await u.tap("scene-go"); await u.wait(300); };
const skillDialog = async (u) => { await sheet(u); await u.page.click("#ctx-action"); await u.waitFor("skill-tile", { name: "Awareness" }, 3000); await u.tap("skill-tile", { where: { name: "Awareness" } }); await u.waitFor("roll-go", null, 3000); };
const fight = async (u) => {
  await scene(u); await u.tap("act-fight");
  const sel = await u.read("foe-select");
  const foe = sel.options.find((o) => /goblin/i.test(o.text)) || sel.options.find((o) => o.value);
  await u.choose("foe-select", foe.value); await u.tap("fight-go"); await u.waitFor("fight-card", null, 3000); await u.wait(300);
};

module.exports = {
  mode: "solo",
  format: "jpeg",          // the vellum texture makes PNGs large: about a fifth of the size
  accept: [
    { kind: "main-varies", why: "the Heroes screen's main action is a big make-tile (rounder by design); every other main button shares one look" },
  ],
  async setup(u) {
    await to(u, "home"); await u.tap("use-pregen"); await u.waitFor("pregen-card", null, 3000); await u.tap("pregen-card", { where: { name: "Archmaster Aodhan" } });
    await u.waitFor("hero-stats", null, 4000); await u.wait(300);
  },
  screens: [
    // First launch: before the app's start-up settings, so the three questions show.
    { name: "First run", storage: false, init: `(() => { try { if (!sessionStorage.getItem("pb.first")) { sessionStorage.setItem("pb.first", "1"); localStorage.setItem("bots.init", "1"); } } catch (_) {} })();`, async open() {} },
    { name: "Heroes", open: (u) => to(u, "home") },
    { name: "New hero", async open(u) { await to(u, "home"); await u.tap("build-hero"); await u.waitFor("wizard", null, 3000); } },
    { name: "Hero sheet", open: (u) => sheet(u) },
    { name: "Hero sheet · Skills", open: (u) => sheet(u, "skills") },
    { name: "Hero sheet · Magic", open: (u) => sheet(u, "magic") },
    { name: "Hero sheet · Gear", open: (u) => sheet(u, "gear") },
    { name: "Hero sheet · Story", open: (u) => sheet(u, "story") },
    { name: "Skill roll", open: skillDialog },
    { name: "Skill roll · result", async open(u) { await skillDialog(u); await u.dice([[20, 5]]); await u.tap("roll-go"); await u.waitFor("roll-result", null, 3000); await u.wait(400); } },
    { name: "Story", open: story },
    { name: "Story · a scene", open: scene },
    { name: "Story · a fight", open: fight },
    { name: "Fight tracker", async open(u) { await fight(u); await to(u, "party"); } },
    { name: "Book", open: (u) => to(u, "rules") },
    { name: "Book · How to Play", async open(u) { await to(u, "rules"); await u.page.click('.ch-tile[data-ch="howtoplay"]'); await u.wait(300); } },
    { name: "Book · Weapons & Armor", async open(u) { await to(u, "rules"); await u.page.click('.ch-tile[data-ch="equipment"]'); await u.wait(300); } },
    { name: "Settings", open: (u) => to(u, "about") },
  ],
};
