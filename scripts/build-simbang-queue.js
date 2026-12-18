#!/usr/bin/env node
/**
 * Call God — add the Simbang Gabi posts to content/queue.json
 * ------------------------------------------------------------------
 * Reads scripts/simbang-gabi.json (36 posts: Nights 1–9, posts A–D) and
 * merges them into the queue, the same way build-queue-from-media.js does:
 *
 *   - Item already POSTED        -> left untouched.
 *   - Item pending / failed      -> caption, media, platforms, slot and
 *                                   comments refreshed from simbang-gabi.json.
 *   - Item skipped, now in the catch-up slot -> back to "pending".
 *   - Not in the queue yet       -> appended as "pending".
 *
 * Each item has a "slot". Only the Simbang Gabi workflow
 * (.github/workflows/simbang-gabi.yml) posts slot items; the regular daily
 * image/video runs ignore them.
 *
 *   simbang-A        4:30 AM  Gospel card     (FB, IG feed, IG Story)
 *   simbang-B        12 PM    short video     (IG Reel, YouTube Shorts, TikTok)
 *   simbang-C        6 PM     reflection card (FB, IG)
 *   simbang-D        9 PM     Gospel video    (FB, IG Reel)
 *   simbang-dawn     7 AM Dec 24, Night 9's Gospel video
 *   simbang-catchup  missed posts (Nights 1–2, and Night 3 A/B), one per run,
 *                    oldest first
 *
 * MEDIA: upload each file to the public CallGod-Assets repo as
 *   simbang/N<night>_<post>.jpg   (A and C, images)
 *   simbang/N<night>_<post>.mp4   (B and D, videos)
 * e.g. simbang/N3_D.mp4. A post whose file isn't online yet just waits;
 * it is never posted without media.
 *
 * USAGE (inside CallGod-Social):
 *   node scripts/build-simbang-queue.js --dry-run   # preview
 *   node scripts/build-simbang-queue.js             # apply
 *   node scripts/build-simbang-queue.js --check     # which media are online
 */
const fs = require("fs");
const path = require("path");

const GITHUB_USERNAME = "mbt-web";
const ASSETS_REPO = "CallGod-Assets";
const QUEUE_PATH = path.join(__dirname, "..", "content", "queue.json");
const POSTS_PATH = path.join(__dirname, "simbang-gabi.json");
const DRY_RUN = process.argv.includes("--dry-run");
const CHECK = process.argv.includes("--check");

const rawUrl = (file) =>
  `https://raw.githubusercontent.com/${GITHUB_USERNAME}/${ASSETS_REPO}/main/${file}`;

function toQueueItem(p) {
  return {
    id: p.id,
    slot: p.slot,
    caption: p.caption,
    mediaType: p.mediaType,
    mediaUrl: rawUrl(p.file),
    platforms: p.platforms,
    commentFacebook: p.commentFacebook,
    commentInstagram: p.commentInstagram,
  };
}

const FIELDS = ["slot", "caption", "mediaType", "mediaUrl", "platforms", "commentFacebook", "commentInstagram"];

async function check(posts) {
  let online = 0;
  for (const p of posts) {
    const url = rawUrl(p.file);
    let ok = false;
    try {
      ok = (await fetch(url, { method: "HEAD" })).ok;
    } catch {}
    if (ok) online++;
    console.log(`${ok ? "✅" : "⏳"} ${p.file.padEnd(18)} ${p.id}  (${p.slot})`);
  }
  console.log(`\n${online} of ${posts.length} media files are online.`);
}

async function main() {
  const posts = JSON.parse(fs.readFileSync(POSTS_PATH, "utf8"));
  if (CHECK) return check(posts);

  const queue = JSON.parse(fs.readFileSync(QUEUE_PATH, "utf8"));
  const index = new Map(queue.map((item, i) => [item.id, i]));
  const stats = { added: [], updated: [], keptPosted: [], unchanged: 0 };

  for (const p of posts) {
    const want = toQueueItem(p);
    if (!index.has(want.id)) {
      queue.push({ ...want, status: "pending", result: null, error: null, postedAt: null });
      stats.added.push(want.id);
      continue;
    }
    const i = index.get(want.id);
    const cur = queue[i];
    if (cur.status === "posted") {
      stats.keptPosted.push(want.id);
      continue;
    }
    // A post that missed its slot and was moved into catch-up gets another chance.
    const revive = cur.status === "skipped" && want.slot.startsWith("simbang-catchup");
    const changed = revive || FIELDS.some((k) => JSON.stringify(cur[k]) !== JSON.stringify(want[k]));
    if (changed) {
      queue[i] = revive ? { ...cur, ...want, status: "pending", skippedAt: undefined } : { ...cur, ...want };
      stats.updated.push(want.id);
    } else {
      stats.unchanged++;
    }
  }

  console.log(`Added:     ${stats.added.length}${stats.added.length ? `  (${stats.added[0]} … ${stats.added[stats.added.length - 1]})` : ""}`);
  console.log(`Updated:   ${stats.updated.length}${stats.updated.length ? `  ${stats.updated.join(", ")}` : ""}`);
  console.log(`Posted (left alone): ${stats.keptPosted.length}`);
  console.log(`Unchanged: ${stats.unchanged}`);

  if (DRY_RUN) {
    console.log("\nDry run: content/queue.json was not changed.");
    return;
  }
  fs.writeFileSync(QUEUE_PATH, JSON.stringify(queue, null, 2) + "\n", "utf8");
  console.log("\ncontent/queue.json updated.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
