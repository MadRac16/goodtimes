// Edition rules shared by the builder (collector), the API and the browser (T8). No AI here (T10 adds Detailed).
export const TARGET = { city: 12, india: 15, world: 10 };
export const MAX_PER_SECTION = 40;
export const LENGTHS = ["short", "medium", "detailed"];
export const SUBJECTS = ["business", "technology", "sports", "entertainment", "science", "health"];

const down = { detailed: "medium", medium: "short", short: "short" };

// Stories the reader wants: general news always, subject stories only if that subject is ticked.
export function visibleStories(stories, subjects) {
  return stories.filter((s) => s.topic === "general" || subjects.has(s.topic));
}

// Busy hours (SPEC §3.8): the top `target` at the chosen length, the rest (up to 40) one length shorter.
export function layoutSection(stories, len, target) {
  return stories.slice(0, MAX_PER_SECTION).map((story, i) => ({ story, len: i < target ? len : down[len] }));
}

// Text for a length. Detailed falls back to Medium + "Read more at <publisher>" until AI text exists (SPEC §5).
export function storyText(story, len) {
  if (len === "short") return { text: story.short };
  if (len === "detailed" && story.detailed) return { detailed: story.detailed };
  const also = story.also.length ? `Also reported by: ${story.also.join(", ")}` : "";
  return { text: story.medium, also, readMore: len === "detailed" ? { publisher: story.publisher, url: story.url } : null };
}
