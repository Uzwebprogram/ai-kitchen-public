import type { DishKey, ProduceKey } from '../components/Food';
import { DISHES, PRODUCE } from './prototype.generated';

/** Kitchen sends an illustration key in `image`; fall back to plov for unknown ones. */
export const dishKey = (image: string): DishKey => (image in DISHES ? (image as DishKey) : 'plov');
export const produceKey = (icon: string | undefined): ProduceKey => (icon && icon in PRODUCE ? (icon as ProduceKey) : 'greens');

// Demo screens still link by illustration key; these map to Kitchen slugs.
const DEMO_SLUG: Record<string, string> = { salad: 'avocado-salad', pasta: 'pesto-pasta' };
export const recipeRef = (id: string) => DEMO_SLUG[id] ?? id;

// Profile allergies are app keys ('allergy.nuts', 'allergy.seafood'); Kitchen uses allergen codes ('nuts', 'fish').
export const allergenCodes = (keys: string[]) => keys.map((k) => (k === 'allergy.seafood' ? 'fish' : k.replace(/^allergy\./, '')));
export const conflictsWith = <A extends { code: string }>(allergens: A[], keys: string[]) => {
  const codes = new Set(allergenCodes(keys));
  return allergens.filter((a) => codes.has(a.code));
};
