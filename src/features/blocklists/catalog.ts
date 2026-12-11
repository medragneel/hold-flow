/** Single source of truth for category metadata. "Custom" is the user's own list. */
const entry = <Id extends string>(id: Id, name: string, description: string, file: string) => ({
  id,
  name,
  description,
  file: `blocklists/${file}.txt`,
  enabledByDefault: id === 'adult',
  source: 'builtin' as const,
});

export const blocklistCatalog = [
  entry('adult', 'Adult content', 'Adult and explicit websites', 'adult'),
  entry('social', 'Social media', 'Social networks and short videos', 'social-media'),
  entry('streaming', 'Video & streaming', 'Entertainment and streaming', 'streaming'),
  entry('gaming', 'Gaming', 'Online games and gaming portals', 'gaming'),
  entry('gambling', 'Gambling', 'Betting and casino websites', 'gambling'),
  entry('shopping', 'Shopping', 'Online and impulse shopping', 'shopping'),
  entry('forums', 'Forums & communities', 'Distracting forums', 'forums'),
  entry('news', 'News & entertainment', 'News feeds and portals', 'news'),
];

export type CategoryId = (typeof blocklistCatalog)[number]['id'];

export const isCategoryId = (v: unknown): v is CategoryId =>
  blocklistCatalog.some((c) => c.id === v);
