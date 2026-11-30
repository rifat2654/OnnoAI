export interface Section {
  id: string;
  title: string;
  emoji: string;
  tagline: string;
  status: 'coming_soon' | 'live';
}

// All six product sections — Coming Soon for the foundation release.
// Flip a section to 'live' here (one place) when that product is built.
export const SECTIONS: Section[] = [
  { id: 'agents',  title: 'ONNO Agents',  emoji: '🤖', tagline: 'AI agents that work for you',        status: 'coming_soon' },
  { id: 'flow',    title: 'ONNO Flow',    emoji: '⚡', tagline: 'Automations & workflows',             status: 'coming_soon' },
  { id: 'studio',  title: 'ONNO Studio',  emoji: '🎬', tagline: 'Create content with AI',              status: 'coming_soon' },
  { id: 'market',  title: 'ONNO Market',  emoji: '🛒', tagline: 'Digital products & services',         status: 'coming_soon' },
  { id: 'books',   title: 'ONNO Books',   emoji: '📚', tagline: 'E-books & learning resources',        status: 'coming_soon' },
  { id: 'academy', title: 'ONNO Academy', emoji: '🎓', tagline: 'Courses & training',                  status: 'coming_soon' },
];

export function getSection(id: string): Section | undefined {
  return SECTIONS.find((s) => s.id === id);
}
