import type { ScheduleWarning } from "@/lib/schedule-warnings";
import type { WeekPlanning } from "@/lib/shift-suggestions";

export interface BoardShift {
  id: string;
  membershipId: string | null;
  date: string;
  start: string;
  end: string;
  breakMinutes: number;
  locationId: string;
  locationName: string;
  positionId: string | null;
  positionName: string | null;
  color: string;
  status: "draft" | "published";
  notes: string;
  past: boolean;
  /** Already under way or over: Clear week leaves it alone. */
  started: boolean;
  warnings: ScheduleWarning[];
  geofenceOverride: { mode: "off" } | { mode: "custom"; lat: number; lng: number; radiusM: number } | null;
  /** As loaded, to tell when someone else has changed it since (see shiftVersion). */
  version: string;
}

export interface BoardMember {
  id: string;
  name: string;
  positionIds: string[];
  locationIds: string[];
}

export interface BoardData {
  businessId: string;
  /** Heads the printed week. */
  businessName: string;
  weekStart: string;
  prevWeek: string;
  nextWeek: string;
  thisWeek: string;
  days: string[];
  today: string;
  shifts: BoardShift[];
  members: BoardMember[];
  positions: { id: string; name: string; color: string }[];
  locations: { id: string; name: string; timezone: string }[];
  scope: { options: { id: string; name: string }[]; selected: string | null; showSwitcher: boolean };
  templates: { id: string; name: string; start: string; end: string; breakMinutes: number; locationId: string | null; positionId: string | null }[];
  holidays: { date: string; name: string; isStatutory: boolean }[];
  canEdit: boolean;
  canPublish: boolean;
  /** Names link to the person's page under People, for those who can open it. */
  canOpenPeople: boolean;
  wages: null | {
    currency: string;
    byDay: Record<string, number>;
    week: number;
    burdenPercent: number | null;
    burdenNote: string | null;
    missingWage: number;
  };
  draftCount: number;
  /** For suggesting hours in the quick-add popover; managers only. */
  planning: WeekPlanning | null;
}
