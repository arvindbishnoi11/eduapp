import { parseXpRules, DEFAULT_XP_RULES } from "./xp.js";

/** XP rules come from platform Settings (admin-configurable), with safe defaults. */
export async function loadXpRules(repo) {
  const stored = await repo.getSettingJson("xpRules", null);
  return parseXpRules(stored);
}

export { DEFAULT_XP_RULES };

/** A lecture is watchable when published and its batch (if any) is accessible. */
export async function canAccessLecture(repo, lecture, access) {
  if (!lecture) return false;
  if (String(lecture.Status || "").toLowerCase() !== "published") return access.isAdmin;
  if (!lecture.BatchId) return true;
  const batch = await repo.find("Batches", lecture.BatchId);
  if (!batch) return true;
  const type = String(batch.AccessType || "public").toLowerCase();
  if (type === "public" || type === "free") return true;
  return access.enrolled(batch.ID);
}
