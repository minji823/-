// Public-facing banner on the home page carousel. linkUrl is optional —
// when null, the banner image renders without a clickable wrapper.
export interface Banner {
  id: string;
  title: string;
  imageUrl: string;
  linkUrl: string | null;
  sortOrder: number;
  isActive: boolean;
}
