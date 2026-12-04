import { BookOpen, Cog, Library, Network, Play, ScrollText, type LucideIcon } from 'lucide-react';
import type { PageId } from './state/store';

export const NAV: readonly {
  id: PageId;
  label: string;
  icon: LucideIcon;
  needsStory: boolean;
  shortcut: string;
}[] = [
  { id: 'library', label: 'Library', icon: Library, needsStory: false, shortcut: 'Ctrl+1' },
  { id: 'story', label: 'Story', icon: ScrollText, needsStory: true, shortcut: 'Ctrl+2' },
  { id: 'map', label: 'Map', icon: Network, needsStory: true, shortcut: 'Ctrl+3' },
  { id: 'codex', label: 'Codex', icon: BookOpen, needsStory: true, shortcut: 'Ctrl+4' },
  { id: 'play', label: 'Play', icon: Play, needsStory: true, shortcut: 'Ctrl+5' },
  { id: 'settings', label: 'Settings', icon: Cog, needsStory: false, shortcut: 'Ctrl+6' },
];
