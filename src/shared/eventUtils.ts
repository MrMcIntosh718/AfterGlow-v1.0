import type { CrewMember, EventItem, EventItinerary, ExpenseItem } from '../types';

/** Generate a collision-resistant ID with a readable prefix. */
export function createId(prefix: string): string {
  const randomPart =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}-${randomPart}`;
}

/** Return the lowest ticket totalPrice across all platforms, or null if no tiers exist. */
export function getMinTicketPrice(event: Pick<EventItem, 'ticketPlatforms'>): number | null {
  const prices = event.ticketPlatforms.flatMap((platform) =>
    platform.tiers.map((tier) => tier.totalPrice).filter((price) => Number.isFinite(price)),
  );
  return prices.length > 0 ? Math.min(...prices) : null;
}

/** Allow only http/https URLs; fall back otherwise so unsafe schemes cannot be stored. */
export function sanitizeHttpUrl(raw: string, fallback: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : fallback;
  } catch {
    return fallback;
  }
}

/** Parse 12-hour ("10:00 PM") or 24-hour ("19:30") time strings into sortable minutes. */
export function parseTimeToMinutes(value: string, afterMidnight = false): number {
  const trimmed = value.trim();
  let totalMinutes: number | null = null;

  const twelveHour = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(trimmed);
  if (twelveHour) {
    let hours = Number(twelveHour[1]);
    const minutes = Number(twelveHour[2]);
    const period = twelveHour[3].toUpperCase();
    if (hours >= 1 && hours <= 12 && minutes <= 59) {
      if (hours === 12) hours = 0;
      if (period === 'PM') hours += 12;
      totalMinutes = hours * 60 + minutes;
    }
  } else {
    const twentyFourHour = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
    if (twentyFourHour) {
      const hours = Number(twentyFourHour[1]);
      const minutes = Number(twentyFourHour[2]);
      if (hours <= 23 && minutes <= 59) {
        totalMinutes = hours * 60 + minutes;
      }
    }
  }

  if (totalMinutes === null) return Number.MAX_SAFE_INTEGER;
  return afterMidnight ? totalMinutes + 1440 : totalMinutes;
}

/** Format either YYYY-MM-DD or a human-readable date string into YYYYMMDD for iCalendar export. */
export function formatIcsDate(dateInput: string): string | null {
  const trimmed = dateInput.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    const [year, month, day] = [Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3])];
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() === year &&
      check.getUTCMonth() === month - 1 &&
      check.getUTCDate() === day
    ) {
      return `${isoMatch[1]}${isoMatch[2]}${isoMatch[3]}`;
    }
    return null;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

/** Escape text values for RFC 5545 iCalendar fields. */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

export interface SettlementTransfer {
  from: string;
  to: string;
  amount: number;
}

/** Compute minimal zero-sum settlement transfers across crew members. */
export function calculateSettlements(
  crew: CrewMember[],
  expenses: ExpenseItem[],
): SettlementTransfer[] {
  const balances: Record<string, number> = {};
  crew.forEach((member) => {
    balances[member.id] = 0;
  });

  expenses.forEach((expense) => {
    const splittingList = expense.splitAmongIds.length > 0 ? expense.splitAmongIds : crew.map((c) => c.id);
    if (splittingList.length === 0) return;
    const share = expense.amount / splittingList.length;

    if (expense.payerId) {
      balances[expense.payerId] = (balances[expense.payerId] ?? 0) + expense.amount;
    }

    splittingList.forEach((id) => {
      balances[id] = (balances[id] ?? 0) - share;
    });
  });

  const debtors = Object.entries(balances)
    .filter(([, bal]) => bal < -0.01)
    .map(([id, bal]) => ({ id, amount: -bal }));

  const creditors = Object.entries(balances)
    .filter(([, bal]) => bal > 0.01)
    .map(([id, bal]) => ({ id, amount: bal }));

  const settlements: SettlementTransfer[] = [];
  let dIdx = 0;
  let cIdx = 0;

  while (dIdx < debtors.length && cIdx < creditors.length) {
    const debtor = debtors[dIdx];
    const creditor = creditors[cIdx];
    const settleAmt = Math.min(debtor.amount, creditor.amount);

    settlements.push({
      from: crew.find((c) => c.id === debtor.id)?.name || 'Former Crew',
      to: crew.find((c) => c.id === creditor.id)?.name || 'Former Crew',
      amount: settleAmt,
    });

    debtor.amount -= settleAmt;
    creditor.amount -= settleAmt;

    if (debtor.amount < 0.01) dIdx += 1;
    if (creditor.amount < 0.01) cIdx += 1;
  }

  return settlements;
}

/** Encode an itinerary into a URL-safe base64 string for sharing without a backend. */
export function encodeItineraryShare(plan: EventItinerary): string {
  const json = JSON.stringify(plan);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Decode and validate a shared itinerary token from URL hash; returns null if malformed. */
export function decodeItineraryShare(encoded: string): EventItinerary | null {
  try {
    const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<EventItinerary>;

    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.eventTitle !== 'string' ||
      typeof parsed.eventDate !== 'string' ||
      typeof parsed.eventVenue !== 'string' ||
      typeof parsed.eventCity !== 'string' ||
      !Array.isArray(parsed.schedule) ||
      !Array.isArray(parsed.crew) ||
      !Array.isArray(parsed.expenses) ||
      !Array.isArray(parsed.checklist)
    ) {
      return null;
    }

    return {
      id: typeof parsed.id === 'string' && parsed.id ? parsed.id : createId('plan'),
      eventId: typeof parsed.eventId === 'string' ? parsed.eventId : createId('event'),
      eventTitle: parsed.eventTitle.slice(0, 200),
      eventDate: parsed.eventDate.slice(0, 100),
      eventDateISO: typeof parsed.eventDateISO === 'string' ? parsed.eventDateISO.slice(0, 20) : undefined,
      eventVenue: parsed.eventVenue.slice(0, 200),
      eventCity: parsed.eventCity.slice(0, 120),
      bannerUrl: sanitizeHttpUrl(
        typeof parsed.bannerUrl === 'string' ? parsed.bannerUrl : '',
        'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=1200&q=80',
      ),
      notes: typeof parsed.notes === 'string' ? parsed.notes.slice(0, 1000) : '',
      schedule: parsed.schedule.slice(0, 50),
      crew: parsed.crew.slice(0, 50),
      expenses: parsed.expenses.slice(0, 200),
      checklist: parsed.checklist.slice(0, 100),
    };
  } catch {
    return null;
  }
}

/** Return a human-readable countdown string for a pass's ISO date and start time. */
export function formatDoorsCountdown(
  dateISO: string | undefined,
  timeStr: string,
  nowMs: number = Date.now(),
): string | null {
  if (!dateISO || !/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) return null;
  const firstTime = timeStr.split(' - ')[0]?.trim() ?? '';
  const mins = parseTimeToMinutes(firstTime);
  const hours = mins < Number.MAX_SAFE_INTEGER ? Math.floor(mins / 60) : 20;
  const minutes = mins < Number.MAX_SAFE_INTEGER ? mins % 60 : 0;

  const [year, month, day] = dateISO.split('-').map(Number);
  const targetMs = new Date(year, month - 1, day, hours, minutes, 0, 0).getTime();
  const diffMs = targetMs - nowMs;

  if (diffMs <= -4 * 60 * 60 * 1000) return 'Event passed';
  if (diffMs <= 0) return 'Doors open / In progress';

  const totalMinutes = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (24 * 60));
  const remHours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const remMinutes = totalMinutes % 60;

  if (days > 0) return `${days}d ${remHours}h ${remMinutes}m`;
  if (remHours > 0) return `${remHours}h ${remMinutes}m`;
  return `${remMinutes}m`;
}
