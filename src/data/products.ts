export type ProductCategory = 'streaming' | 'gaming' | 'audio' | 'design';

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  category: ProductCategory;
  image: string;
  badge?: string;
}

export const products: Product[] = [];