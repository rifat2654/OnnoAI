// Product categories — management groupings only (NOT products).
// Rifat will provide his final catalog categories later; extend these lists then.
export const PRODUCT_SECTIONS = ['market', 'books'] as const;
export type ProductSection = (typeof PRODUCT_SECTIONS)[number];

export const PRODUCT_CATEGORIES: Record<ProductSection, string[]> = {
  market: ['Digital Product', 'Template', 'Software', 'Service', 'Other'],
  books: ['eBook', 'Guide', 'Course Material', 'Other'],
};

export function isValidCategory(section: string, category: string): boolean {
  return (PRODUCT_CATEGORIES as Record<string, string[]>)[section]?.includes(category) ?? false;
}
