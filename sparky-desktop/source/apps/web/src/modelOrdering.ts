import type { ProviderInstanceId } from "@sparky/contracts";
import * as Arr from "effect/Array";
import * as Order from "effect/Order";

export interface ModelSlugItem {
  readonly slug: string;
}

export interface ProviderModelItem extends ModelSlugItem {
  readonly instanceId: ProviderInstanceId;
}

export function providerModelKey(instanceId: ProviderInstanceId, slug: string): string {
  return `${instanceId}:${slug}`;
}

function rankByValue(values: ReadonlyArray<string>): ReadonlyMap<string, number> {
  return new Map(Arr.map(values, (value, index) => [value, index] as const));
}

function toSet(
  values: ReadonlySet<string> | ReadonlyArray<string> | undefined,
): ReadonlySet<string> {
  return values instanceof Set ? values : new Set(values ?? []);
}

function byOptionalRank<T>(rank: (item: T) => number | undefined): Order.Order<T> {
  return Order.mapInput(Order.Number, (item: T) => rank(item) ?? Number.POSITIVE_INFINITY);
}

function byTrueFirst<T>(predicate: (item: T) => boolean): Order.Order<T> {
  return Order.mapInput(Order.flip(Order.Boolean), predicate);
}

export function sortModelsForProviderInstance<T extends ModelSlugItem>(
  models: ReadonlyArray<T>,
  options?: {
    readonly modelOrder?: ReadonlyArray<string>;
    readonly favoriteModels?: ReadonlySet<string> | ReadonlyArray<string>;
    readonly groupFavorites?: boolean;
  },
): T[] {
  const modelOrder = options?.modelOrder ?? [];
  const favoriteModels = toSet(options?.favoriteModels);
  const orderBySlug = rankByValue(modelOrder);
  const originalOrder = rankByValue(Arr.map(models, (model) => model.slug));
  const orders: Array<Order.Order<T>> = [
    ...(options?.groupFavorites === true
      ? [byTrueFirst<T>((model) => favoriteModels.has(model.slug))]
      : []),
    byOptionalRank((model) => orderBySlug.get(model.slug)),
    byOptionalRank((model) => originalOrder.get(model.slug)),
  ];

  return Arr.sort(models, Order.combineAll(orders));
}

export function sortProviderModelItems<T extends ProviderModelItem>(
  items: ReadonlyArray<T>,
  options?: {
    readonly favoriteModelKeys?: ReadonlySet<string> | ReadonlyArray<string>;
    readonly groupFavorites?: boolean;
    readonly instanceOrder?: ReadonlyArray<ProviderInstanceId>;
  },
): T[] {
  if (items.length < 2) return items.slice();

  const favoriteModelKeys =
    options?.groupFavorites === true ? toSet(options.favoriteModelKeys) : undefined;
  const instanceOrder = rankByValue(options?.instanceOrder ?? []);
  const originalOrder = new Map<string, number>();
  let hasFavorite = false;
  const ranked = items.map((item, index) => {
    const key = providerModelKey(item.instanceId, item.slug);
    originalOrder.set(key, index);
    const favorite = favoriteModelKeys?.has(key) === true ? 1 : 0;
    hasFavorite ||= favorite === 1;
    return {
      item,
      key,
      favorite,
      instanceRank: instanceOrder.get(item.instanceId) ?? Infinity,
      originalRank: index,
    };
  });

  const hasDuplicateKeys = originalOrder.size !== items.length;
  if (!hasFavorite && instanceOrder.size === 0 && !hasDuplicateKeys) return items.slice();

  // A repeated key used the last input index before, with stable order within its ties.
  if (hasDuplicateKeys) {
    for (const row of ranked) row.originalRank = originalOrder.get(row.key)!;
  }
  ranked.sort(
    (left, right) =>
      right.favorite - left.favorite ||
      (left.instanceRank === right.instanceRank ? 0 : left.instanceRank - right.instanceRank) ||
      left.originalRank - right.originalRank,
  );
  return ranked.map(({ item }) => item);
}
