export interface Section {
  id: string;
  title: string;
  emoji: string;
  tagline: string;
  description: string;
  features: string[];
  status: 'coming_soon' | 'live';
}

// All six product sections — Coming Soon for the foundation release.
// Flip a section to 'live' here (one place) when that product is built.
export const SECTIONS: Section[] = [
  {
    id: 'agents', title: 'Onno Agents', emoji: '🤖',
    tagline: 'AI agents that work for you',
    description: 'Smart AI agents that can research, write, plan and complete tasks for you — right inside Telegram.',
    features: ['Personal AI assistants', 'Task automation agents', 'Business & study agents'],
    status: 'coming_soon',
  },
  {
    id: 'flow', title: 'Onno Flow', emoji: '⚡',
    tagline: 'Automations & workflows',
    description: 'Connect your everyday work into simple automated flows, so repetitive tasks happen on their own.',
    features: ['Ready-made workflow templates', 'Step-by-step flow builder', 'Scheduled automations'],
    status: 'coming_soon',
  },
  {
    id: 'studio', title: 'Onno Studio', emoji: '🛠️',
    tagline: 'Build websites & apps with AI',
    description: 'Create complete websites and apps with AI — describe your idea and watch it come to life, no coding needed.',
    features: ['AI website builder', 'AI app builder', 'No-code friendly'],
    status: 'coming_soon',
  },
  {
    id: 'market', title: 'Onno Market', emoji: '🛒',
    tagline: 'Digital products & services',
    description: 'A marketplace for quality digital products and services from Onno AI and trusted creators.',
    features: ['Digital products', 'Creator services', 'Secure in-app purchases'],
    status: 'coming_soon',
  },
  {
    id: 'books', title: 'Onno Books', emoji: '📚',
    tagline: 'E-books & learning resources',
    description: 'Practical e-books and guides on AI, business, skills and technology — in Bangla and English.',
    features: ['AI & technology e-books', 'Business & skill guides', 'Bangla + English library'],
    status: 'coming_soon',
  },
  {
    id: 'academy', title: 'Onno Academy', emoji: '🎓',
    tagline: 'Courses & training',
    description: 'Learn AI and digital skills step by step with structured courses designed for beginners.',
    features: ['Beginner-friendly courses', 'Step-by-step lessons', 'Certificates on completion'],
    status: 'coming_soon',
  },
];

export function getSection(id: string): Section | undefined {
  return SECTIONS.find((s) => s.id === id);
}
