import type { Campaign } from './campaign';

// Admin-curated campaign carousel on the public home page. A titled section
// holding an ordered list of campaigns the admin picked. The home page renders
// active carousels in sortOrder; the admin management page sees all of them.
export interface HomeCarousel {
  id: string;
  title: string;
  sortOrder: number;
  isActive: boolean;
  // Campaigns in display order (carousel item sortOrder).
  campaigns: Campaign[];
}
