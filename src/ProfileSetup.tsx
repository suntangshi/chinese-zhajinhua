import { useState } from "react";
import { api } from "./paths";
import type { Profile } from "./types";

export function ProfileSetup({ empty, onSaved }: { empty: boolean; onSaved: (players: Profile[], player: Profile) => void }) {
  const [expanded, setExpanded] = useState(empty);
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [fileKey, setFileKey] = useState(0);
  async function loadImage(file?: File) {
    setAvatar(""); setMessage("");
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
      setMessage("请选择10MB以内的PNG、JPEG或WebP图片"); return;
    }
    setBusy(true);
    const url = URL.createObjectURL(file);
    try {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = canvas.height = 128;
      const context = canvas.getContext("2d"); if (!context) throw Error("浏览器无法处理图片");
      const side = Math.min(image.width, image.height);
      context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 128, 128);
      setAvatar(canvas.toDataURL("image/png"));
    } catch { setMessage("无法读取该图片，请重新选择"); }
    finally { URL.revokeObjectURL(url); setBusy(false); }
  }
  async function save(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await api("/api/profiles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, avatar }) });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "保存失败，请重试");
      onSaved(data.players, data.player); setName(""); setAvatar(""); setFileKey(x => x + 1);
      setMessage("已保存，可从玩家列表选择；还可以继续添加朋友。");
    } catch (error) { setMessage(error instanceof Error ? error.message : "保存失败，请重试"); }
    finally { setBusy(false); }
  }
  return <details className="profile-setup" open={empty || expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{empty ? "首次使用：添加玩家和头像" : "添加玩家和头像"}</summary>
    <p>名单初始为空，由你添加。保存后，同一服务的朋友都能在下拉列表中选择。头像可留空，使用昵称图标。</p>
    <form onSubmit={save}>
      <label>玩家昵称<input aria-label="新玩家昵称" value={name} maxLength={16} required disabled={busy} onChange={e => setName(e.target.value)} /></label>
      <label>玩家头像（可选）<input key={fileKey} aria-label="新玩家头像" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e => void loadImage(e.target.files?.[0])} /></label>
      {avatar && <img src={avatar} width="64" height="64" alt="新玩家头像预览" />}
      <button type="submit" disabled={busy || !name.trim()}>{busy ? "正在处理…" : "保存玩家"}</button>
      {message && <p role="status">{message}</p>}
    </form>
  </details>;
}
