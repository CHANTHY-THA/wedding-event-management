import type { LayoutMode } from './auth.service';
import { UserRole } from './wedding.models';

export const ROLE_LABELS: Record<UserRole, string> = {
  couple: 'Couple',
  planner: 'Planner',
  staff: 'Check-in staff',
  helper: 'Family helper',
};

/** Pages each role may open. Gifts are sensitive, so planners and staff never see them. */
export const PAGE_ROLES = {
  events: ['couple', 'planner'],
  dashboard: ['couple', 'planner'],
  schedule: ['couple', 'planner'],
  guests: ['couple', 'planner'],
  templates: ['couple', 'planner'],
  /** The template catalogue (the workspace's "Add Template" tab). */
  addTemplate: ['couple', 'planner'],
  seating: ['couple', 'planner'],
  gallery: ['couple', 'planner'],
  checkIn: ['couple', 'planner', 'staff'],
  gifts: ['couple', 'helper'],
  budget: ['couple', 'planner'],
  vendors: ['couple', 'planner'],
  tasks: ['couple', 'planner', 'helper'],
} satisfies Record<string, UserRole[]>;

export type PageKey = keyof typeof PAGE_ROLES;

const PAGE_PATHS: Record<PageKey, string> = {
  events: '/events',
  dashboard: '/dashboard',
  schedule: '/schedule',
  guests: '/guests',
  templates: '/templates',
  addTemplate: '/templates',
  seating: '/seating',
  gallery: '/gallery',
  checkIn: '/check-in',
  gifts: '/gifts',
  budget: '/budget',
  vendors: '/vendors',
  tasks: '/tasks',
};

export function canOpen(role: UserRole, page: PageKey): boolean {
  // A page missing from the list is closed rather than crashing the route guard.
  return (PAGE_ROLES[page] as UserRole[] | undefined)?.includes(role) ?? false;
}

/**
 * Where a role lands after signing in, or when it opens a page it may not see. The sidebar
 * layout skips the event list and starts on the first sidebar page instead.
 */
export function homePathFor(role: UserRole, layoutMode: LayoutMode = 'workspace'): string {
  const page = (Object.keys(PAGE_PATHS) as PageKey[]).find(
    (key) => canOpen(role, key) && !(layoutMode === 'sidebar' && key === 'events'),
  )!;
  return PAGE_PATHS[page];
}
