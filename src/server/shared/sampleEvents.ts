/**
 * Sample Events Fallback Data
 * 
 * Curated sample events for when Ticketmaster API is not configured.
 * All events are marked with `isSample: true` to prevent confusion with live inventory.
 */

import type { EventItem } from '../../types';

export const SAMPLE_EVENTS: EventItem[] = [
  {
    id: 'sample-001',
    title: 'Neon Nights Festival',
    category: 'EDM / Festival',
    artistOrPerformer: 'DJ Shadow, Kaskade, Above & Beyond',
    venue: 'Brooklyn Mirage',
    city: 'New York',
    state: 'NY',
    postalCode: '11201',
    latitude: 40.6782,
    longitude: -73.9442,
    date: '2026-06-20',
    formattedDate: 'Saturday, June 20, 2026',
    time: '10:00 PM',
    doorsOpen: '8:30 PM',
    bannerUrl: 'https://images.unsplash.com/photo-1574269409628-dbf9f65e8698?auto=format&fit=crop&w=1200&q=80',
    description: 'An unforgettable night of electronic music under the stars. Featuring top DJs and immersive light shows.',
    lineup: [
      { time: '8:30 PM', act: 'Opening Acts', stage: 'Main Stage' },
      { time: '10:00 PM', act: 'DJ Shadow, Kaskade', stage: 'Main Stage' },
      { time: '12:00 AM', act: 'Above & Beyond', stage: 'Main Stage' },
    ],
    rating: 4.7,
    reviewsCount: 342,
    ageRestriction: 'All Ages',
    priceAlertActive: false,
    tags: ['EDM', 'Festival', 'Electronic', 'New York'],
    ticketPlatforms: [
      {
        platformName: 'Ticketmaster',
        logoColor: '#026cdf',
        reliabilityScore: 98,
        directUrl: 'https://www.ticketmaster.com/sample-event',
        tiers: [
          {
            tierName: 'General Admission',
            basePrice: 75,
            fee: 10,
            totalPrice: 85,
            availableCount: 250,
            dealScore: 'Best Value',
            inStock: true,
            feeEstimated: false,
          },
        ],
      },
    ],
    isSample: true, // CRITICAL: Mark as sample event
    sourceProvider: 'sample',
  },
  {
    id: 'sample-002',
    title: 'Summer Jazz at the Park',
    category: 'Concert',
    artistOrPerformer: 'The Blue Note Quartet',
    venue: 'Central Park Bandshell',
    city: 'New York',
    state: 'NY',
    postalCode: '10024',
    latitude: 40.7829,
    longitude: -73.9654,
    date: '2026-07-15',
    formattedDate: 'Wednesday, July 15, 2026',
    time: '7:00 PM',
    doorsOpen: '6:00 PM',
    bannerUrl: 'https://images.unsplash.com/photo-1514117445513-ffbedbd28ac8?auto=format&fit=crop&w=1200&q=80',
    description: 'Relaxing jazz under the summer sky. A perfect evening in Central Park.',
    lineup: [
      { time: '6:00 PM', act: 'Opening Set', stage: 'Main Stage' },
      { time: '7:00 PM', act: 'The Blue Note Quartet', stage: 'Main Stage' },
    ],
    rating: 4.9,
    reviewsCount: 521,
    ageRestriction: 'All Ages',
    priceAlertActive: false,
    tags: ['Jazz', 'Concert', 'Summer', 'New York'],
    ticketPlatforms: [
      {
        platformName: 'Ticketmaster',
        logoColor: '#026cdf',
        reliabilityScore: 98,
        directUrl: 'https://www.ticketmaster.com/sample-event',
        tiers: [
          {
            tierName: 'General Admission',
            basePrice: 45,
            fee: 6,
            totalPrice: 51,
            availableCount: 300,
            dealScore: 'Best Value',
            inStock: true,
            feeEstimated: false,
          },
        ],
      },
    ],
    isSample: true, // CRITICAL: Mark as sample event
    sourceProvider: 'sample',
  },
];

/**
 * Get sample events for a specific category (if available).
 */
export function getSampleEventsByCategory(category?: string): EventItem[] {
  if (!category) return SAMPLE_EVENTS;
  
  const categoryMap: Record<string, string> = {
    Concert: 'Concert',
    'EDM / Festival': 'EDM / Festival',
    Sports: 'Sports',
    Comedy: 'Comedy',
    Theater: 'Theater',
  };
  
  const targetCategory = categoryMap[category] || category;
  return SAMPLE_EVENTS.filter((ev) => ev.category === targetCategory);
}

/**
 * Check if an event is a sample event.
 */
export function isSampleEvent(event: EventItem): boolean {
  return Boolean(event.isSample);
}

/**
 * Filter out sample events from a list (for production use).
 */
export function filterOutSampleEvents(events: EventItem[]): EventItem[] {
  return events.filter((ev) => !isSampleEvent(ev));
}