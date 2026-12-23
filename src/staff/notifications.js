// Notifications the person hasn't read yet, newest first
import { supabase } from "../lib/supabase.js";

// Older notes are shown on the page but don't count towards the badge
const RECENT_DAYS = 30;

export async function loadNotifications() {
  const since = new Date(Date.now() - RECENT_DAYS * 86_400_000).toISOString();
  const [notes, reads] = await Promise.all([
    supabase.from("notifications").select("id, kind, title, body, link, created_at").gte("created_at", since).order("created_at", { ascending: false }),
    supabase.from("notification_reads").select("notification_id").gte("read_at", since),
  ]);
  if (notes.error || reads.error) throw notes.error ?? reads.error;
  const read = new Set(reads.data.map((row) => row.notification_id));
  return notes.data.map((note) => ({ ...note, read: read.has(note.id) }));
}

export async function markRead(ids) {
  if (ids.length === 0) return;
  const { error } = await supabase
    .from("notification_reads")
    .upsert(ids.map((id) => ({ notification_id: id })), { onConflict: "notification_id,user_id", ignoreDuplicates: true });
  if (error) throw error;
}
