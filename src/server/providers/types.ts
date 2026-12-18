import type { EventItem } from '../../types.ts';

export interface EventSearchParams {
  keyword?: string;
  postalCode?: string;
  city?: string;
  stateCode?: string;
  category?: string;
  from?: string;
  to?: string;
  latitude?: number;
  longitude?: number;
  radiusMiles?: number;
  size?: number;
  page?: number;
}

export interface EventSearchPage {
  events: EventItem[];
  page: number;
  totalPages: number;
}

export interface LiveSuggestionItem {
  type: 'artist' | 'venue' | 'event';
  title: string;
  subtitle: string;
  value: string;
}

export interface EventProvider {
  readonly name: string;
  isConfigured(): boolean;
  searchEvents(params: EventSearchParams): Promise<EventSearchPage>;
  suggest?(query: string): Promise<LiveSuggestionItem[]>;
}

export interface WeatherForecast {
  available: boolean;
  source: string;
  locationName?: string;
  date: string;
  temperature?: number;
  temperatureUnit?: string;
  shortForecast?: string;
  detailedForecast?: string;
  windSpeed?: string;
  precipitationChance?: number | null;
  isDaytime?: boolean;
  reason?: string;
}

export interface WeatherProvider {
  readonly name: string;
  getForecast(params: { latitude: number; longitude: number; date: string }): Promise<WeatherForecast>;
}

export type NearbyPoiKind = 'all' | 'food' | 'drinks' | 'attractions';

export interface NearbyPoi {
  id: string;
  name: string;
  category: 'Food' | 'Drinks' | 'Attraction';
  address: string;
  latitude: number;
  longitude: number;
  distanceMiles: number;
  source: 'OpenStreetMap';
}

export interface PoiProvider {
  readonly name: string;
  searchNearby(params: {
    latitude: number;
    longitude: number;
    kind?: NearbyPoiKind;
    radiusMeters?: number;
  }): Promise<NearbyPoi[]>;
}

export interface CheckoutSessionParams {
  amountCents: number;
  currency: string;
  description: string;
  successUrl: string;
  cancelUrl: string;
  referenceId: string;
}

export interface CheckoutSessionResult {
  id: string;
  url: string;
  provider: string;
}

export interface PaymentProvider {
  readonly name: string;
  isConfigured(): boolean;
  createCheckout(params: CheckoutSessionParams): Promise<CheckoutSessionResult>;
  verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean;
}

export interface WalletPassRequest {
  eventId: string;
  eventTitle: string;
  venue: string;
  date: string;
  holderName: string;
  tier: string;
  barcodeNumber: string;
}

export interface WalletPassResult {
  issued: boolean;
  provider: string;
  message: string;
  passUrl?: string;
}

export interface WalletPassProvider {
  readonly name: string;
  isConfigured(): boolean;
  issuePass(request: WalletPassRequest): Promise<WalletPassResult>;
}
