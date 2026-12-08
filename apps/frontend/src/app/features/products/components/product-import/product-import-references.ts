import type { ImportReferences } from './product-import.service';

export const REFERENCE_COLUMNS: Record<string, string> = {
  category_id: 'category',
  brand_id: 'brand',
  base_uom_id: 'base_unit',
  tax_category_id: 'tax_category',
  price_list_id: 'price_list',
  store_id: 'store',
  storage_location_id: 'storage_location',
};
export type ReferenceKind = keyof typeof REFERENCE_COLUMNS;
export function referenceItems(
  refs: ImportReferences,
  column: string,
): Record<string, any>[] {
  const lists: Record<string, Record<string, any>[]> = {
    category_id: refs.categories,
    brand_id: refs.brands,
    base_uom_id: refs.uoms,
    tax_category_id: refs.taxes,
    price_list_id: refs.priceLists,
    store_id: refs.stores,
    storage_location_id: refs.locations,
  };
  return lists[column] || [];
}
export function referenceId(item: Record<string, any>): number {
  return Number(item['id'] ?? item['category_id']);
}
export function referenceLabel(
  refs: ImportReferences,
  column: string,
  item: Record<string, any>,
): string {
  const name = String(item['name'] ?? item['category_name'] ?? '').trim();
  const code = String(item['code'] ?? item['category_code'] ?? '').trim();
  if (column === 'category_id') {
    const parent = String(
      item['parent_category_name'] ||
        refs.categories.find(
          (parent) =>
            referenceId(parent) === Number(item['parent_category_id']),
        )?.['name'] ||
        '',
    ).trim();
    return `${parent && parent !== name ? parent + ' → ' : ''}${name}${code ? ' (' + code + ')' : ''}`;
  }
  if (column === 'storage_location_id') {
    const store = refs.stores.find(
      (store) => referenceId(store) === Number(item['store_id']),
    );
    return `${store ? referenceLabel(refs, 'store_id', store) + ' → ' : ''}${name}${code ? ' (' + code + ')' : ''}`;
  }
  return `${name}${code ? ' (' + code + ')' : ''}`;
}

export function resolveReference(
  refs: ImportReferences,
  column: string,
  value: string,
  items = referenceItems(refs, column),
): { id: number | null; ambiguous: boolean } {
  const key = (text: unknown) =>
    String(text ?? '')
      .trim()
      .toLocaleLowerCase();
  const exact = items.filter(
    (item) => key(referenceLabel(refs, column, item)) === key(value),
  );
  const matches = exact.length
    ? exact
    : items.filter((item) =>
        [
          item['name'],
          item['category_name'],
          item['code'],
          item['category_code'],
        ].some((text) => text != null && key(text) === key(value)),
      );
  const unique = [
    ...new Map(matches.map((item) => [referenceId(item), item])).values(),
  ];
  return {
    id: unique.length === 1 ? referenceId(unique[0]) : null,
    ambiguous: unique.length > 1,
  };
}
