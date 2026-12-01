// 3กอการ์ดเกม: สถิติรวมของทุกคน เก็บใน Netlify Blobs
// GET  /api/stats  -> { games:[...] } เกมล่าสุดก่อน
// POST /api/stats  -> บันทึก 1 เกม (เกมออนไลน์ส่งซ้ำได้ ระบบจะนับครั้งเดียว)
import { getStore } from "@netlify/blobs";

const KEY = "games";
const MAX_GAMES = 3000;

const clean = (v, n) => String(v ?? "").replace(/[<>&"'`\\\u0000-\u001f]/g, "").trim().slice(0, n);
const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...extra },
  });

function validGame(g) {
  if (!g || typeof g !== "object") return null;
  const id = String(g.id || "");
  if (!/^[a-z0-9-]{4,40}$/.test(id)) return null;
  const m = ["ai", "pvp", "net"].includes(g.m) ? g.m : null;
  if (!m) return null;
  if (!Array.isArray(g.s) || g.s.length < 2 || g.s.length > 6) return null;
  const s = [];
  for (const sd of g.s) {
    if (!sd || typeof sd !== "object" || !Array.isArray(sd.h) || !sd.h.length || sd.h.length > 3) return null;
    const h = [];
    for (const x of sd.h) {
      if (!Array.isArray(x)) return null;
      const hid = String(x[0] || "");
      if (!/^[a-z0-9_]{1,16}$/.test(hid)) return null;
      h.push([hid, clean(x[1], 24) || hid]);
    }
    const tm = Number.isInteger(sd.tm) && sd.tm >= 0 && sd.tm < 6 ? sd.tm : 0;
    s.push({ n: clean(sd.n, 24) || "ไม่มีชื่อ", tm, b: !!sd.b, h });
  }
  const w = g.w === null ? null : Number.isInteger(g.w) && s.some((x) => x.tm === g.w) ? g.w : undefined;
  if (w === undefined) return null;
  return {
    id,
    t: Date.now(),
    m,
    lv: ["easy", "normal", "hard"].includes(g.lv) ? g.lv : "normal",
    tm: !!g.tm,
    w,
    s,
  };
}

export default async (req) => {
  const store = getStore({ name: "gang-stats", consistency: "strong" });

  if (req.method === "GET") {
    const games = (await store.get(KEY, { type: "json" })) || [];
    return json({ games }, 200, { "cache-control": "no-store" });
  }

  if (req.method === "POST") {
    let body;
    try {
      const text = await req.text();
      if (text.length > 4000) return json({ error: "too big" }, 413);
      body = JSON.parse(text);
    } catch {
      return json({ error: "bad json" }, 400);
    }
    const g = validGame(body);
    if (!g) return json({ error: "bad game" }, 400);

    // อ่าน แก้ แล้วเขียนกลับแบบมีเงื่อนไข ถ้ามีคนเขียนพร้อมกันจะลองใหม่
    for (let attempt = 0; attempt < 6; attempt++) {
      const cur = await store.getWithMetadata(KEY, { type: "json" });
      const games = Array.isArray(cur?.data) ? cur.data : [];
      if (games.some((x) => x.id === g.id)) return json({ ok: true, dup: true });
      const next = [g, ...games].slice(0, MAX_GAMES);
      const res = cur
        ? await store.setJSON(KEY, next, { onlyIfMatch: cur.etag })
        : await store.setJSON(KEY, next, { onlyIfNew: true });
      if (res.modified) return json({ ok: true });
      await new Promise((r) => setTimeout(r, 80 + Math.random() * 200));
    }
    return json({ error: "busy, try again" }, 503);
  }

  return json({ error: "method not allowed" }, 405, { allow: "GET, POST" });
};

export const config = { path: "/api/stats" };
