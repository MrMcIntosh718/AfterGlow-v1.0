import { EventItem } from '../types';

export interface TicketmasterStatus {
  connected: boolean;
  hasKey: boolean;
  message: string;
}

export async function checkTicketmasterStatus(): Promise<TicketmasterStatus> {
  try {
    const res = await fetch('/api/ticketmaster/status');
    if (!res.ok) {
      return {
        connected: false,
        hasKey: false,
        message: `HTTP ${res.status} from status endpoint`,
      };
    }
    return await res.json();
  } catch (err: any) {
    return {
      connected: false,
      hasKey: false,
      message: err.message || 'Error connecting to Ticketmaster proxy',
    };
  }
}

export async function fetchTicketmasterEvents(params: {
  keyword?: string;
  postalCode?: string;
  city?: string;
  stateCode?: string;
  category?: string;
  from?: string;
  to?: string;
  size?: string;
  page?: number;
}): Promise<{ success: boolean; events: EventItem[]; message?: string; page?: number; totalPages?: number }> {
  try {
    const searchParams = new URLSearchParams();
    if (params.keyword) searchParams.set('keyword', params.keyword);
    if (params.postalCode) searchParams.set('postalCode', params.postalCode);
    if (params.city) searchParams.set('city', params.city);
    if (params.stateCode) searchParams.set('stateCode', params.stateCode);
    if (params.category && params.category !== 'All') searchParams.set('category', params.category);
    if (params.from) searchParams.set('from', params.from);
    if (params.to) searchParams.set('to', params.to);
    if (params.size) searchParams.set('size', params.size);
    if (params.page !== undefined) searchParams.set('page', String(params.page));

    const res = await fetch(`/api/ticketmaster/events?${searchParams.toString()}`);
    if (!res.ok) {
      return { success: false, events: [], message: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return {
      success: data.success ?? true,
      events: data.events || [],
      message: data.message,
      page: data.page,
      totalPages: data.totalPages,
    };
  } catch (err: any) {
    console.warn('[Ticketmaster Fetch Error]', err);
    return { success: false, events: [], message: err.message };
  }
}

export interface LiveSuggestion {
  type: 'artist' | 'venue' | 'event';
  title: string;
  subtitle: string;
  value: string;
}

export interface TicketmasterSuggestionsResult {
  success: boolean;
  suggestions: LiveSuggestion[];
  error?: {
    code: string;
    message: string;
    upstreamStatus?: number;
  };
}

export async function fetchTicketmasterSuggestions(
  query: string,
  signal?: AbortSignal,
): Promise<TicketmasterSuggestionsResult> {
  try {
    const trimmed = query.trim();
    if (trimmed.length < 2) return { success: true, suggestions: [] };
    const res = await fetch(`/api/ticketmaster/suggest?q=${encodeURIComponent(trimmed)}`, { signal });
    const data = await res.json().catch(() => null);
    const suggestions = Array.isArray(data?.suggestions) ? data.suggestions : [];
    if (!res.ok || data?.success === false) {
      return {
        success: false,
        suggestions: [],
        error: {
          code: typeof data?.error?.code === 'string' ? data.error.code : `http_${res.status}`,
          message: typeof data?.error?.message === 'string'
            ? data.error.message
            : `Ticketmaster suggestions request failed (HTTP ${res.status}).`,
          upstreamStatus: typeof data?.error?.upstreamStatus === 'number'
            ? data.error.upstreamStatus
            : undefined,
        },
      };
    }
    return { success: true, suggestions };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      return { success: false, suggestions: [], error: { code: 'aborted', message: 'Request cancelled.' } };
    }
    return {
      success: false,
      suggestions: [],
      error: { code: 'network_error', message: 'Unable to reach Ticketmaster suggestions right now.' },
    };
  }
}
