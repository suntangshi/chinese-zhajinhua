import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[c],
  );
export function createProfiles(directory) {
  function raw() {
    try {
      const db = JSON.parse(
        fs.readFileSync(path.join(directory, "players.json"), "utf8"),
      );
      return (db.players || [])
        .filter((p) => p.id && p.name)
        .map((p) => ({
          id: String(p.id),
          name: String(p.name).slice(0, 40),
          avatarData: p.avatarData,
          version:
            p.version || db.updatedAt ||
            fs.statSync(path.join(directory, "players.json")).mtimeMs,
        }));
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  }
  function list() {
    return raw().map((p) => ({
      id: p.id, name: p.name, version: p.version,
      avatar: `/api/profiles/${encodeURIComponent(p.id)}/avatar?v=${p.version}`,
    }));
  }
  function image(id) {
    const p = raw().find((p) => p.id === id);
    if (!p) return null;
    if (p.avatarData) return { type: "image/png", bytes: Buffer.from(p.avatarData, "base64") };
    for (const filename of [
      path.join(directory, "avatars", p.id + ".jpg"),
      path.join(
        directory,
        "avatars",
        crypto.createHash("sha256").update(p.name).digest("hex") + ".jpg",
      ),
    ]) {
      try {
        return { type: "image/jpeg", bytes: fs.readFileSync(filename) };
      } catch {}
    }
    return {
      type: "image/svg+xml",
      bytes: Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="16" fill="#e5dfca"/><text x="40" y="43" text-anchor="middle" dominant-baseline="middle" font-size="${p.name.length > 2 ? 20 : 28}" fill="#253c32">${escape(p.name.slice(0, 4))}</text></svg>`,
      ),
    };
  }
  function add({ name, avatar } = {}) {
    if (typeof name !== "string" || !name.trim() || name.trim().length > 16 || /[\x00-\x1f\x7f]/.test(name))
      throw Error("昵称需为1–16个字符");
    name = name.trim();
    const players = raw();
    if (players.length >= 100) throw Error("玩家名单最多100人");
    if (players.some(p => p.name.normalize("NFKC").toLowerCase() === name.normalize("NFKC").toLowerCase()))
      throw Error("该昵称已存在，请从列表选择");
    let avatarData;
    if (avatar) {
      if (typeof avatar !== "string" || !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(avatar)) throw Error("请选择有效图片");
      const bytes = Buffer.from(avatar.split(",")[1], "base64");
      if (bytes.length < 24 || bytes.length > 256 * 1024 || bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" || bytes.toString("ascii",12,16) !== "IHDR" || bytes.readUInt32BE(16) < 1 || bytes.readUInt32BE(16) > 256 || bytes.readUInt32BE(20) < 1 || bytes.readUInt32BE(20) > 256)
        throw Error("头像需为不超过256×256、256KB的PNG图片");
      avatarData = bytes.toString("base64");
    }
    const player = { id: crypto.randomUUID(), name, avatarData, version: Date.now() };
    players.push(player);
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const temporary = path.join(directory, ".players-" + crypto.randomUUID() + ".tmp");
    try {
      fs.writeFileSync(temporary, JSON.stringify({ players, updatedAt: Date.now() }), { mode: 0o600 });
      fs.renameSync(temporary, path.join(directory, "players.json"));
    } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
    return list().find(p => p.id === player.id);
  }
  return { list, image, add, find: (id) => list().find((p) => p.id === id) };
}
